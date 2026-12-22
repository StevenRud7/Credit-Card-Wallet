"""Merge per-source snapshots on a draft into its proposed card fields.

Precedence (PROJECT_BRIEF.md 9.2): opencard-db is the primary base for card records;
open-points (issuer pages + Wayback history) is next, then us-credit-card-benefits, which
is primary for statement credits and a cross-check otherwise.
Sign-up bonuses use the most recent `as_of` among sources. Every merged field records
its provenance; disagreements are left for `reconcile` to report.
"""

from __future__ import annotations

import hashlib
from datetime import date
from decimal import Decimal
from typing import Any

from carddata.adapters.common import slugify
from carddata.models import (
    CapGroup,
    CapPeriod,
    CardFile,
    DataStatus,
    Earn,
    EarnMatch,
    Exclusion,
    Fee,
    MatchType,
    Provenance,
    UpstreamSnapshot,
)

PRIMARY_ORDER = ["opencard", "openpoints", "benefits"]
CREDITS_ORDER = ["benefits", "opencard", "openpoints"]

# Our own neutral palette for generic card visuals (never issuer artwork).
PALETTE = [
    "#22314f", "#1f4e79", "#2e5e4e", "#5b2a86", "#7a2e2e", "#3d4451", "#0f5257",
    "#6b4f1d", "#264653", "#4a3f6b", "#1b3b5f", "#5c3d2e", "#2f4858", "#3b5249",
]  # fmt: skip

UPSTREAM_CAP_PERIODS = {
    "month": CapPeriod.MONTH,
    "monthly": CapPeriod.MONTH,
    "quarter": CapPeriod.QUARTER,
    "quarterly": CapPeriod.QUARTER,
    "calendar_year": CapPeriod.CALENDAR_YEAR,
    "year": CapPeriod.CALENDAR_YEAR,
    "annual": CapPeriod.CALENDAR_YEAR,
    "cardmember_year": CapPeriod.CARDMEMBER_YEAR,
    "anniversary_year": CapPeriod.CARDMEMBER_YEAR,
}


def palette_color(slug: str) -> str:
    digest = hashlib.sha256(slug.encode()).digest()
    return PALETTE[digest[0] % len(PALETTE)]


def _ordered(
    upstream: dict[str, UpstreamSnapshot], order: list[str]
) -> list[tuple[str, UpstreamSnapshot]]:
    keys = [k for k in order if k in upstream] + sorted(k for k in upstream if k not in order)
    return [(k, upstream[k]) for k in keys]


def _prov(snapshot: UpstreamSnapshot) -> Provenance:
    return Provenance(source=snapshot.ref.split(":", 1)[0])


def _as_of(snapshot: UpstreamSnapshot, today: date) -> date:
    return snapshot.last_verified or today


def _earn_rules(
    snapshot: UpstreamSnapshot, today: date, notes: list[str]
) -> tuple[list[Earn], list[CapGroup]]:
    valid_from = _as_of(snapshot, today)
    rules: dict[tuple[str, str | None], Earn] = {}
    caps: dict[str, CapGroup] = {}
    base = snapshot.base_multiplier
    if base is None:
        notes.append("no base earn rate upstream; assumed 1x")
        base = Decimal(1)
    rules[("base", None)] = Earn(
        match=EarnMatch(type=MatchType.BASE), multiplier=base, valid_from=valid_from
    )
    for item in snapshot.earn:
        if not item.targets:
            continue
        cap_id = None
        if item.cap_cents:
            period = UPSTREAM_CAP_PERIODS.get(item.cap_period or "")
            if period is None:
                notes.append(
                    f"cap on {item.label!r} has unknown period {item.cap_period!r}; ignored"
                )
            else:
                cap_id = slugify(item.label, 40)
                caps[cap_id] = CapGroup(
                    id=cap_id,
                    amount_cents=item.cap_cents,
                    period=period,
                    rate_after_cap=base,
                    valid_from=valid_from,
                )
        activation = "activation" in item.targets
        for target in item.targets:
            if target == "activation":
                continue
            kind, _, category = target.partition(":")
            match = EarnMatch(type=MatchType(kind), category=category or None)
            key = (kind, category or None)
            existing = rules.get(key)
            if existing is not None and existing.multiplier >= item.multiplier:
                notes.append(f"duplicate {target} rule {item.multiplier}x ({item.label!r}) dropped")
                continue
            rules[key] = Earn(
                match=match,
                multiplier=item.multiplier,
                cap_group=cap_id,
                requires_activation=activation,
                notes=f"{item.label} ({item.note})" if item.note else item.label,
                valid_from=valid_from,
            )
    return list(rules.values()), list(caps.values())


def _first(
    ordered: list[tuple[str, UpstreamSnapshot]], attr: str
) -> tuple[Any, UpstreamSnapshot | None]:
    """First non-empty value of `attr` in precedence order, and the snapshot it came from."""
    for _, snap in ordered:
        value = getattr(snap, attr)
        if value not in (None, [], ""):
            return value, snap
    return None, None


def merge_draft(card: CardFile, known_issuers: set[str], today: date) -> CardFile:
    upstream = card.upstream
    ordered = _ordered(upstream, PRIMARY_ORDER)
    prov: dict[str, Provenance] = {}
    notes: list[str] = []

    name, name_src = _first(ordered, "name")
    issuer, issuer_src = _first(ordered, "issuer")
    network, network_src = _first(ordered, "network")
    program, program_src = _first(ordered, "program")
    status, status_src = _first(ordered, "status")
    url, url_src = _first(ordered, "public_url")
    for field_name, src in (
        ("name", name_src),
        ("issuer", issuer_src),
        ("network", network_src),
        ("program", program_src),
        ("status", status_src),
        ("public_url", url_src),
    ):
        if src is not None:
            prov[field_name] = _prov(src)

    fees: list[Fee] = []
    fee_snap = next((s for _, s in ordered if s.annual_fee_cents is not None), None)
    if fee_snap is not None:
        fx_snap = next((s for _, s in ordered if s.fx_fee_bps is not None), None)
        fees.append(
            Fee(
                annual_fee_cents=fee_snap.annual_fee_cents or 0,
                first_year_fee_cents=fee_snap.first_year_fee_cents,
                fx_fee_bps=fx_snap.fx_fee_bps if fx_snap else None,
                valid_from=_as_of(fee_snap, today),
            )
        )
        prov["fees[0].annual_fee_cents"] = _prov(fee_snap)
        if fx_snap is not None:
            prov["fees[0].fx_fee_bps"] = _prov(fx_snap)

    earn: list[Earn] = []
    caps: list[CapGroup] = []
    earn_snap = next((s for _, s in ordered if s.earn or s.base_multiplier is not None), None)
    if earn_snap is not None:
        earn, caps = _earn_rules(earn_snap, today, notes)
        prov["earn"] = _prov(earn_snap)

    exclusions = sorted({e for _, s in ordered for e in s.exclusions})

    credit_snap = next((s for _, s in _ordered(upstream, CREDITS_ORDER) if s.credits), None)
    credits = list(credit_snap.credits) if credit_snap else []
    if credit_snap is not None:
        prov["credits"] = _prov(credit_snap)

    bonus_snaps = [s for _, s in ordered if s.signup_bonus is not None]
    bonus_snap = max(bonus_snaps, key=lambda s: s.signup_bonus.valid_from) if bonus_snaps else None  # type: ignore[union-attr]
    bonuses = [bonus_snap.signup_bonus] if bonus_snap and bonus_snap.signup_bonus else []
    first_reward = bonuses[0].reward if bonuses else None
    if first_reward and first_reward.points is not None and first_reward.program != program:
        notes.append(
            f"bonus program {first_reward.program!r} from {bonus_snap.ref.split(':')[0]} "  # type: ignore[union-attr]
            f"aligned to the card's program {program!r}"
        )
        reward = first_reward.model_copy(update={"program": program})
        bonuses = [bonuses[0].model_copy(update={"reward": reward})]
    if bonus_snap is not None:
        prov["signup_bonuses[0]"] = _prov(bonus_snap)

    for source, snap in ordered:
        notes += [f"[{source}] {n}" for n in snap.notes]
        notes += [f"[{source}] unmapped: {u}" for u in snap.unmapped]
    if issuer and issuer not in known_issuers:
        notes.append(f"issuer {issuer!r} is not in catalog/issuers.yaml yet")

    ready = bool(issuer in known_issuers and network and program and earn)
    sources: list[str] = []
    for _, snap in ordered:
        sources += [s for s in snap.sources if s not in sources]

    return card.model_copy(
        update={
            "name": name or card.name,
            "issuer": issuer or card.issuer,
            "network": network or card.network,
            "program": program,
            "status": status or card.status,
            "public_url": url,
            "fees": fees,
            "earn": earn,
            "cap_groups": caps,
            "exclusions": [Exclusion(category=c, note="from upstream label") for c in exclusions],
            "credits": credits,
            "signup_bonuses": bonuses,
            "provenance": prov,
            "sources": sources,
            "draft_notes": list(dict.fromkeys(notes)),
            "data_status": DataStatus.NEEDS_REVIEW if ready else DataStatus.DRAFT,
            "upstream": dict(ordered),  # stable order, whatever order sources were imported in
        }
    )
