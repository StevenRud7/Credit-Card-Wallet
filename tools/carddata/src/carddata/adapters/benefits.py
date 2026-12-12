"""us-credit-card-benefits adapter (MIT). Reads cards/<issuer>/*.json; personal cards only.

Read fields: id, name, issuer, network, isBusiness, currency, annualFee, afWaivedFirstYear,
discontinued, url, signupBonus, lastVerified, sources, earn, benefits (credits only).
Never read: imageUrl, legacyIds.
"""

from __future__ import annotations

import json
from collections.abc import Iterator
from datetime import timedelta
from pathlib import Path
from typing import Any

from carddata.adapters import AdapterRecord
from carddata.adapters.common import (
    clean_name,
    dollars_to_cents,
    parse_date,
    plain_url,
    slugify,
    source_urls,
    to_decimal,
)
from carddata.mappings import load_mapping
from carddata.models import (
    BonusReward,
    CardKind,
    CardStatus,
    Credit,
    CreditFrequency,
    MatchHints,
    ResetBasis,
    SignupBonus,
    UpstreamEarn,
    UpstreamSnapshot,
)

SOURCE = "benefits"


def read(checkout: Path, commit_sha: str) -> Iterator[AdapterRecord]:
    mapping = load_mapping(SOURCE)
    for path in sorted((checkout / "cards").rglob("*.json")):
        raw: dict[str, Any] = json.loads(path.read_text(encoding="utf-8"))
        if raw.get("isBusiness"):
            continue
        yield _record(raw, path.relative_to(checkout).as_posix(), commit_sha, mapping)


def _slug(upstream_id: str, mapping: dict[str, Any]) -> str:
    for prefix, replacement in mapping["id_prefixes"].items():
        if upstream_id.startswith(prefix):
            return str(replacement) + upstream_id[len(prefix) :]
    return upstream_id


def _program(currency: str | None, issuer: str | None, mapping: dict[str, Any]) -> str | None:
    if currency == "USD":
        usd: dict[str, str] = mapping["usd_program"]
        return usd.get(issuer or "", usd["default"])
    if currency is None:
        return None
    program = mapping["currencies"].get(currency)
    return str(program) if program else None


def _earn(raw: dict[str, Any], mapping: dict[str, Any], unmapped: list[str]) -> list[UpstreamEarn]:
    out: list[UpstreamEarn] = []
    for rate in (raw.get("earn") or {}).get("rates", []):
        category = str(rate.get("category"))
        channel = str(rate.get("channel", "any"))
        multiplier = to_decimal(rate.get("rate"))
        merchants = rate.get("merchants")
        label = f"{category} ({channel})" + (f": {merchants}" if merchants else "")
        if multiplier is None:
            unmapped.append(f"earn rate without multiplier: {label}")
            continue
        notes: list[str] = []
        if merchants:
            notes.append(f"limited to: {merchants}")
        if rate.get("note"):
            notes.append(str(rate["note"]))
        if channel == "direct":
            notes.append("direct bookings only")
        if rate.get("endDate"):
            notes.append(f"ends {rate['endDate']}")
        targets: list[str] = []
        if merchants and channel == "direct" and category not in mapping["special_categories"]:
            # e.g. "rideshare (direct): Lyft" is a merchant rate, not all rideshare.
            unmapped.append(
                f"earn {multiplier}x {label!r}: brand/merchant-specific (needs merchant catalog)"
            )
        elif category in mapping["report_categories"]:
            unmapped.append(
                f"earn {multiplier}x {label!r}: {mapping['report_categories'][category]}"
            )
        elif category in mapping["special_categories"]:
            targets = [mapping["special_categories"][category]]
        elif category in mapping["categories"]:
            ours = mapping["categories"][category]
            kind = mapping["channels"].get(channel)
            if kind is None:
                unmapped.append(f"earn channel {channel!r} on {label!r}")
            else:
                targets = [f"{kind}:{ours}"]
        else:
            unmapped.append(f"earn category {category!r} not mapped")
        cap = rate.get("cap")
        out.append(
            UpstreamEarn(
                label=label,
                multiplier=multiplier,
                targets=targets,
                cap_cents=dollars_to_cents(cap.get("amount")) if isinstance(cap, dict) else None,
                cap_period=str(cap.get("period"))
                if isinstance(cap, dict) and cap.get("period")
                else None,
                note="; ".join(notes) or None,
            )
        )
    return out


def _credits(
    raw: dict[str, Any], mapping: dict[str, Any], unmapped: list[str], as_of: Any
) -> list[Credit]:
    credits: list[Credit] = []
    for b in raw.get("benefits", []):
        if b.get("type") != "credit":
            continue
        amount = dollars_to_cents(b.get("value"))
        name = str(b.get("name") or b.get("id"))
        if not amount:
            unmapped.append(f"credit {name!r} has no amount")
            continue
        freq_raw = b.get("frequency")
        every_n: int | None = None
        if freq_raw in mapping["credit_frequencies"]:
            frequency = CreditFrequency(mapping["credit_frequencies"][freq_raw])
        elif (
            freq_raw == "custom"
            and isinstance(b.get("intervalMonths"), int)
            and b["intervalMonths"] % 12 == 0
        ):
            frequency = CreditFrequency.EVERY_N_YEARS
            every_n = b["intervalMonths"] // 12
        else:
            unmapped.append(f"credit {name!r} frequency {freq_raw!r} not mapped")
            continue
        basis = mapping["alignments"].get(b.get("alignment"))
        if basis is None:
            unmapped.append(f"credit {name!r} alignment {b.get('alignment')!r} not mapped")
            continue
        end = parse_date(b.get("endDate"))
        hint_cat = mapping["benefit_categories"].get(b.get("category"))
        credits.append(
            Credit(
                id=slugify(str(b.get("id") or name)),
                name=name,
                amount_cents=amount,
                frequency=frequency,
                every_n_years=every_n,
                reset_basis=ResetBasis(basis),
                match_hints=MatchHints(
                    keywords=[str(k) for k in b.get("matchKeywords") or []],
                    categories=[hint_cat] if hint_cat else [],
                ),
                enrollment_required=bool(b.get("enrollmentRequired")),
                notes=b.get("notes"),
                valid_from=as_of,
                valid_to=end + timedelta(days=1) if end else None,
            )
        )
    return credits


def _record(
    raw: dict[str, Any], rel_path: str, commit_sha: str, mapping: dict[str, Any]
) -> AdapterRecord:
    upstream_id = str(raw["id"])
    issuer = mapping["issuers"].get(raw.get("issuer"))
    unmapped: list[str] = []
    notes: list[str] = []
    if issuer is None:
        unmapped.append(f"issuer: {raw.get('issuer')}")
    network = mapping["networks"].get(raw.get("network"))
    if network is None:
        unmapped.append(f"network: {raw.get('network')}")
    program = _program(raw.get("currency"), issuer, mapping)
    if program is None:
        unmapped.append(f"reward currency: {raw.get('currency')}")

    last_verified = parse_date(raw.get("lastVerified"))
    annual = dollars_to_cents(raw.get("annualFee"))
    first_year = 0 if raw.get("afWaivedFirstYear") else annual

    bonus = None
    sb = raw.get("signupBonus")
    if isinstance(sb, dict) and sb.get("amount"):
        as_of = parse_date(sb.get("asOf")) or last_verified
        spend = dollars_to_cents(sb.get("spend"))
        days = sb.get("days")
        if as_of and spend is not None and isinstance(days, int) and days > 0:
            cents = dollars_to_cents(sb["amount"])
            if raw.get("currency") == "USD" and cents:
                reward = BonusReward(cents=cents)  # cash bonus, even on Chase cash-back cards
            else:
                reward = BonusReward(points=int(sb["amount"]), program=program)
            bonus = SignupBonus(
                reward=reward, min_spend_cents=spend, window_days=days, valid_from=as_of
            )
        else:
            unmapped.append("sign-up bonus missing date, spend or days")

    earn_info = raw.get("earn") or {}
    as_of_credits = last_verified or parse_date(earn_info.get("lastVerified"))
    credits = _credits(raw, mapping, unmapped, as_of_credits) if as_of_credits else []
    if earn_info.get("notes"):
        notes.append(f"earn note: {earn_info['notes']}")

    snapshot = UpstreamSnapshot(
        ref=f"{SOURCE}@{commit_sha[:12]}:{rel_path}",
        name=clean_name(str(raw.get("name") or upstream_id)),
        issuer=issuer,
        network=network,
        card_kind=CardKind.PERSONAL,
        status=CardStatus.DISCONTINUED if raw.get("discontinued") else CardStatus.AVAILABLE,
        annual_fee_cents=annual,
        first_year_fee_cents=first_year,
        program=program,
        base_multiplier=to_decimal(earn_info.get("baseRate")),
        earn=_earn(raw, mapping, unmapped),
        signup_bonus=bonus,
        credits=credits,
        public_url=plain_url(raw.get("url")),
        last_verified=last_verified,
        sources=source_urls(raw.get("sources"), notes),
        unmapped=unmapped,
    )
    return AdapterRecord(
        upstream_id=upstream_id,
        issuer=issuer,
        proposed_slug=_slug(upstream_id, mapping),
        snapshot=snapshot.model_copy(update={"notes": notes}),
    )
