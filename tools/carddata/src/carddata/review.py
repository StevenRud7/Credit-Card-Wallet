"""`carddata review <slug>`: verify a draft against the issuer and promote it to catalog/.

Minimal first version (PROJECT_BRIEF.md 9.4.4):
- shows the proposed card and the source conflicts side by side
- lets the reviewer pick a source per conflicting field (or keep the merged value)
- requires at least one issuer-domain source URL (the links are the verification)
- writes catalog/cards/<issuer>/<slug>.yaml with data_status verified and removes the draft
- re-verifying an existing card never edits effective-dated rows in place: changed rows are
  closed (valid_to = today) and new rows added (valid_from = today); changes are logged
  to changelog.yaml
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import date
from typing import Any
from urllib.parse import urlsplit

from pydantic import BaseModel

from carddata import yamlio
from carddata.catalog import Catalog, write_card
from carddata.merge import _earn_rules
from carddata.models import (
    CardFile,
    ChangelogEntry,
    ChangelogFile,
    DataStatus,
    Effective,
    Provenance,
)
from carddata.paths import DataPaths
from carddata.reconcile import Conflict, _conflicts

# Conflict field -> how to apply a source's value to the card.
SCALAR_FIELDS = {"issuer", "network", "status", "program"}


class ReviewError(RuntimeError):
    pass


@dataclass(slots=True)
class PromoteResult:
    card: CardFile
    changelog: list[ChangelogEntry] = field(default_factory=list)


def conflicts_for(draft: CardFile) -> list[Conflict]:
    return _conflicts(draft.upstream)


def apply_choice(card: CardFile, conflict_field: str, source: str, today: date) -> CardFile:
    """Take `source`'s value for one conflicting field."""
    snap = card.upstream.get(source)
    if snap is None:
        raise ReviewError(f"{card.slug}: no upstream source {source!r}")
    if conflict_field in SCALAR_FIELDS:
        return card.model_copy(update={conflict_field: getattr(snap, conflict_field)})
    if conflict_field in ("annual fee", "first-year fee", "foreign transaction fee"):
        if not card.fees:
            raise ReviewError(f"{card.slug}: no fee entry to update")
        attr = {
            "annual fee": "annual_fee_cents",
            "first-year fee": "first_year_fee_cents",
            "foreign transaction fee": "fx_fee_bps",
        }[conflict_field]
        fee = card.fees[0].model_copy(update={attr: getattr(snap, attr)})
        return card.model_copy(update={"fees": [fee, *card.fees[1:]]})
    if conflict_field == "sign-up bonus":
        bonuses = [snap.signup_bonus] if snap.signup_bonus else []
        return card.model_copy(update={"signup_bonuses": bonuses})
    if conflict_field.startswith("earn "):
        notes: list[str] = []
        earn, caps = _earn_rules(snap, today, notes)
        return card.model_copy(update={"earn": earn, "cap_groups": caps})
    if conflict_field.startswith("name"):
        return card.model_copy(update={"name": snap.name})
    raise ReviewError(f"don't know how to apply field {conflict_field!r}")


def check_sources(card: CardFile, catalog: Catalog, urls: Sequence[str]) -> list[str]:
    issuer = next((i for i in catalog.issuers.issuers if i.slug == card.issuer), None)
    if issuer is None:
        raise ReviewError(f"{card.slug}: issuer {card.issuer!r} is not in catalog/issuers.yaml")
    clean = [u.strip() for u in urls if u.strip()]
    if not clean:
        raise ReviewError("at least one issuer source URL is required")
    for url in clean:
        parts = urlsplit(url)
        if parts.scheme != "https" or parts.query or parts.fragment:
            raise ReviewError(f"use a plain https URL without query/fragment: {url}")
    if issuer.domains and not any(
        (urlsplit(u).hostname or "").endswith(tuple(issuer.domains)) for u in clean
    ):
        raise ReviewError(f"at least one URL must be on {', '.join(issuer.domains)}")
    return clean


def _key(entry: BaseModel) -> Any:
    """Identity of an effective-dated entry (what 'the same rule' means)."""
    data = entry.model_dump(mode="json", exclude={"valid_from", "valid_to"})
    if "match" in data:
        m = data["match"]
        return (
            "earn",
            m["type"],
            m.get("category"),
            m.get("merchant"),
            data.get("portal_only"),
            data.get("intro_months"),
            data.get("apple_pay_only", False),
        )
    if "id" in data:
        return ("id", data["id"])
    if "annual_fee_cents" in data:
        return ("fee",)
    if "reward" in data:
        return ("bonus", data.get("is_public_offer"))
    return ("other", str(data))


def _values(entry: BaseModel) -> Any:
    # valid_to is part of an open entry's value (a changed end date is a change).
    return entry.model_dump(mode="json", exclude={"valid_from"})


def _evolve[E: Effective](
    old: list[E], new: list[E], today: date, label: str, slug: str, log: list[ChangelogEntry]
) -> list[E]:
    """Keep history: unchanged rows stay; changed/removed open rows are closed today;
    new or changed values are added from today."""
    # History = entries that already ended; everything else is current (maybe with a future end).
    out: list[E] = [e for e in old if e.valid_to is not None and e.valid_to <= today]
    open_old = {_key(e): e for e in old if e.valid_to is None or e.valid_to > today}
    new_by_key = {_key(e): e for e in new}
    for key, e in open_old.items():
        replacement = new_by_key.get(key)
        if replacement is not None and _values(replacement) == _values(e):
            out.append(e)
            continue
        if e.valid_from < today:  # an entry created today is replaced, not closed
            out.append(e.model_copy(update={"valid_to": today}))
        if replacement is None:
            log.append(
                ChangelogEntry(
                    date=today, card=slug, summary=_clip(f"{label} removed: {_describe(e)}")
                )
            )
    for key, e in new_by_key.items():
        prev = open_old.get(key)
        if prev is not None and _values(prev) == _values(e):
            continue
        out.append(e.model_copy(update={"valid_from": today}))
        summary = (
            f"{label} changed ({_describe(e)}): {_changed_fields(prev, e)}"
            if prev
            else f"{label} added: {_describe(e)}"
        )
        log.append(ChangelogEntry(date=today, card=slug, summary=_clip(summary)))
    return out


# The database's changelog summary column holds 300 characters.
SUMMARY_MAX = 300
_SHORT = 40


def _clip(text: str) -> str:
    return text if len(text) <= SUMMARY_MAX else text[: SUMMARY_MAX - 1].rstrip() + "…"


def _changed_fields(old: BaseModel, new: BaseModel) -> str:
    """Which fields changed; short values show old -> new (long ones, like notes, don't)."""
    before, after = _values(old), _values(new)
    parts = []
    for name in sorted(before.keys() | after.keys()):
        a, b = before.get(name), after.get(name)
        if a == b:
            continue
        shown = f"{name}: {a} -> {b}"
        parts.append(shown if len(str(a)) <= _SHORT and len(str(b)) <= _SHORT else name)
    return "; ".join(parts)


def _describe(entry: BaseModel) -> str:
    data = _values(entry)
    if "match" in data:
        m = data["match"]
        return f"{data['multiplier']}x {m.get('category') or m.get('merchant') or m['type']}"
    if "annual_fee_cents" in data:
        return f"annual fee ${data['annual_fee_cents'] / 100:,.2f}"
    if "amount_cents" in data and "name" in data:
        return f"{data['name']} ${data['amount_cents'] / 100:,.2f}"
    if "points" in data and "name" in data:
        return f"{data['name']} ({data['points']:,} points)"
    if "min_spend_cents" in data:
        return _describe_bonus(data)
    return str({k: v for k, v in data.items() if v not in (None, [], {})})


def _describe_bonus(data: dict[str, Any]) -> str:
    reward = data.get("reward") or {}
    parts = []
    if reward.get("points"):
        parts.append(f"{reward['points']:,} points")
    elif reward.get("cents"):
        parts.append(f"${reward['cents'] / 100:,.2f}")
    if data.get("rewards_match"):
        m = data["rewards_match"]
        parts.append(f"{m['multiplier']}x rewards match for {m['days']} days")
    return (
        f"{' + '.join(parts)} after ${data['min_spend_cents'] / 100:,.2f} "
        f"in {data['window_days']} days"
    )


def promote(
    draft: CardFile,
    existing: CardFile | None,
    catalog: Catalog,
    source_urls: Sequence[str],
    today: date,
) -> PromoteResult:
    urls = check_sources(draft, catalog, source_urls)
    if draft.program is None:
        raise ReviewError(f"{draft.slug}: choose a reward program first")
    sources = list(dict.fromkeys([*urls, *draft.sources, *(existing.sources if existing else [])]))
    provenance = {
        k: Provenance(source=v.source, verified_on=today) for k, v in draft.provenance.items()
    } | {"verification": Provenance(source="issuer", verified_on=today)}

    log: list[ChangelogEntry] = []
    fees, earn, caps, credits, bonuses, awards = (
        draft.fees,
        draft.earn,
        draft.cap_groups,
        draft.credits,
        draft.signup_bonuses,
        draft.point_awards,
    )
    if existing is not None:
        fees = _evolve(existing.fees, draft.fees, today, "fee", draft.slug, log)
        earn = _evolve(existing.earn, draft.earn, today, "earn rate", draft.slug, log)
        caps = _evolve(existing.cap_groups, draft.cap_groups, today, "cap", draft.slug, log)
        credits = _evolve(existing.credits, draft.credits, today, "credit", draft.slug, log)
        bonuses = _evolve(
            existing.signup_bonuses, draft.signup_bonuses, today, "sign-up bonus", draft.slug, log
        )
        awards = _evolve(
            existing.point_awards, draft.point_awards, today, "points award", draft.slug, log
        )

    card = draft.model_copy(
        update={
            "data_status": DataStatus.VERIFIED,
            "last_verified_on": today,
            "sources": sources,
            "provenance": provenance,
            "fees": fees,
            "earn": earn,
            "cap_groups": caps,
            "credits": credits,
            "signup_bonuses": bonuses,
            "point_awards": awards,
            "upstream": {},
            "draft_notes": [],
        }
    )
    CardFile.model_validate(card.model_dump())  # re-run verified-card validation
    return PromoteResult(card=card, changelog=log)


def write_promotion(paths: DataPaths, result: PromoteResult, draft_path: Any) -> None:
    card = result.card
    write_card(card, paths.cards / card.issuer / f"{card.slug}.yaml")
    if draft_path is not None and draft_path.exists():
        draft_path.unlink()
    if result.changelog:
        # Round-trip load/dump keeps the file's comments.
        doc = yamlio.load(paths.changelog) if paths.changelog.exists() else None
        if doc is None:
            doc = yamlio.loads("entries: []\n")
        if doc.get("entries") is None:
            doc["entries"] = []
        for entry in result.changelog:
            doc["entries"].append(entry.model_dump(mode="json", exclude_none=True))
        ChangelogFile.model_validate(yamlio.plain(doc))
        yamlio.dump(doc, paths.changelog)
