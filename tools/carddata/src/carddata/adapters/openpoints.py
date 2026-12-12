"""open-points adapter (data ODbL 1.0). Reads data/us/cards/<issuer>/*.json; personal cards.

Each upstream file is an `initial.state` plus dated `events` (JSON-pointer changes, each
with official-page / Wayback sources). The current state is rebuilt by replaying every
event in force today that applies to new applicants (`audience` new or all).

Read fields: name, issuer, network, segment, status, program, annual_fee, fx_fee_bps, earn,
offers.public, links.official, sources. Nothing account-like exists upstream.
"""

from __future__ import annotations

import copy
import json
from collections.abc import Iterator
from datetime import date
from decimal import Decimal
from pathlib import Path
from typing import Any

from carddata import clock
from carddata.adapters import AdapterRecord
from carddata.adapters.common import clean_name, parse_date, plain_url, source_urls
from carddata.mappings import load_mapping
from carddata.models import (
    BonusReward,
    CardKind,
    CardStatus,
    SignupBonus,
    UpstreamEarn,
    UpstreamSnapshot,
)

SOURCE = "openpoints"
DAYS_PER_MONTH = 30
APPLIES_TO_NEW = {"new", "all"}


def _event_date(effective: object) -> date | None:
    """`effective` is a date, or a window {not_before, not_after} from Wayback snapshots;
    the change is known to be in force by `not_after`."""
    if isinstance(effective, dict):
        return parse_date(effective.get("not_after")) or parse_date(effective.get("not_before"))
    return parse_date(effective)


def _pointer(path: str) -> list[str]:
    return [p.replace("~1", "/").replace("~0", "~") for p in path.lstrip("/").split("/")]


def _apply(state: dict[str, Any], change: dict[str, Any]) -> None:
    *parents, last = _pointer(str(change["path"]))
    node = state
    for key in parents:
        if not isinstance(node.get(key), dict):
            node[key] = {}
        node = node[key]
    if change["op"] == "remove":
        node.pop(last, None)
    else:  # "set" / "add"
        node[last] = copy.deepcopy(change.get("to"))


def replay(raw: dict[str, Any], today: date) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """Current state for new applicants, plus the events applied (oldest first)."""
    state: dict[str, Any] = copy.deepcopy(raw["initial"]["state"])
    dated = []
    for i, event in enumerate(raw.get("events") or []):
        when = _event_date(event.get("effective"))
        if when is None or when > today or event.get("audience") not in APPLIES_TO_NEW:
            continue
        dated.append((when, i, event))
    applied = [event for _, _, event in sorted(dated, key=lambda t: (t[0], t[1]))]
    for event in applied:
        for change in event.get("changes") or []:
            _apply(state, change)
    return state, applied


def _money(value: object) -> int | None:
    """{amount: cents, currency: USD} -> cents; "none" (known absent) -> 0."""
    if value == "none":
        return 0
    if isinstance(value, dict) and value.get("currency") in (None, "USD"):
        amount = value.get("amount")
        return amount if isinstance(amount, int) else None
    return None


def _latest_access(raw: dict[str, Any], applied: list[dict[str, Any]]) -> date | None:
    dates = [
        parse_date(s.get("accessed"))
        for block in [raw["initial"], *applied]
        for s in block.get("sources") or []
    ]
    known = [d for d in dates if d is not None]
    return max(known) if known else None


def _earn(
    state: dict[str, Any], mapping: dict[str, Any], cobrand: bool
) -> tuple[Decimal | None, list[UpstreamEarn], list[str]]:
    base: Decimal | None = None
    earn: list[UpstreamEarn] = []
    unmapped: list[str] = []
    for key, item in sorted((state.get("earn") or {}).items()):
        if not isinstance(item, dict):
            continue
        label = str(item.get("label") or key)
        per = _money(item.get("per")) or 100
        points = item.get("points")
        if not isinstance(points, int | float):
            unmapped.append(f"earn {label!r}: no points value")
            continue
        # Plain notation without trailing zeros ("10", never "1E+1").
        multiplier = Decimal(format((Decimal(str(points)) * 100 / per).normalize(), "f"))
        category = mapping["categories"].get(item.get("category"))
        channel = item.get("channel") or "any"
        if item.get("rotating"):
            category = "rotating"
        elif category == "groceries" and "online" in label.lower():
            category = "online_groceries"
        if category is None:
            unmapped.append(f"earn {multiplier}x {label!r}: category {item.get('category')!r}")
            continue
        if category == "base":
            if channel == "any":
                base = multiplier
            else:
                unmapped.append(f"earn {multiplier}x {label!r}: base rate limited to {channel}")
            continue
        notes: list[str] = []
        if category == "rotating":
            targets = ["rotating"]
        elif channel == "portal":
            targets = [f"portal:{category}"]
        elif channel == "direct" and cobrand and category in ("airfare", "hotels"):
            # A co-brand card's "direct" rate is for that airline/hotel brand only.
            unmapped.append(
                f"earn {multiplier}x {label!r}: brand/merchant-specific (needs merchant catalog)"
            )
            continue
        else:
            targets = [f"category:{category}"]
            if channel == "direct":
                notes.append("direct bookings only")
        if item.get("min_transaction"):
            notes.append(f"minimum transaction {item['min_transaction']}")
        if item.get("cap_group"):
            notes.append(f"shares cap group {item['cap_group']!r} upstream")
        cap = item.get("cap") or None
        cap_cents = _money(cap.get("amount")) if isinstance(cap, dict) else None
        cap_period = None
        if isinstance(cap, dict):
            cap_period = mapping["cap_periods"].get(cap.get("period"))
            if cap_period is None:
                unmapped.append(f"cap period {cap.get('period')!r} on {label!r}")
        earn.append(
            UpstreamEarn(
                label=label,
                multiplier=multiplier,
                targets=targets,
                cap_cents=cap_cents,
                cap_period=cap_period,
                note="; ".join(notes) or None,
            )
        )
    return base, earn, unmapped


def _bonus(
    state: dict[str, Any],
    program: str | None,
    as_of: date | None,
    mapping: dict[str, Any],
    notes: list[str],
    unmapped: list[str],
) -> SignupBonus | None:
    offer = (state.get("offers") or {}).get("public")
    if not isinstance(offer, dict) or not offer.get("tiers") or as_of is None:
        return None
    tiers = offer["tiers"]
    if len(tiers) > 1:
        notes.append(f"public offer has {len(tiers)} tiers; only the first is used")
    tier = tiers[0]
    rewards = tier.get("rewards") or []
    spend = _money(tier.get("spend"))
    months = tier.get("months")
    if not rewards or spend is None or not isinstance(months, int):
        unmapped.append("public offer without reward, spend or months")
        return None
    first = rewards[0]
    if first.get("type") == "points" and isinstance(first.get("points"), int):
        reward_program = mapping["programs"].get(first.get("program"), program)
        reward = BonusReward(points=first["points"], program=reward_program)
    elif (cents := _money(first.get("amount"))) is not None and cents > 0:
        reward = BonusReward(cents=cents)
    else:
        unmapped.append(f"public offer reward type {first.get('type')!r}")
        return None
    if len(rewards) > 1:
        notes.append("public offer includes extra rewards beyond the first")
    notes.append(f"bonus window {months} months converted to {months * DAYS_PER_MONTH} days")
    return SignupBonus(
        reward=reward,
        min_spend_cents=spend,
        window_days=months * DAYS_PER_MONTH,
        eligibility_notes=offer.get("eligibility_text"),
        valid_from=as_of,
    )


def read(checkout: Path, commit_sha: str) -> Iterator[AdapterRecord]:
    today = clock.today()
    for path in sorted((checkout / "data" / "us" / "cards").glob("*/*.json")):
        raw: dict[str, Any] = json.loads(path.read_text(encoding="utf-8"))
        state, applied = replay(raw, today)
        if state.get("segment") != "personal":
            continue
        yield _record(raw, state, applied, path.relative_to(checkout).as_posix(), commit_sha)


def _record(
    raw: dict[str, Any],
    state: dict[str, Any],
    applied: list[dict[str, Any]],
    rel_path: str,
    commit_sha: str,
) -> AdapterRecord:
    mapping = load_mapping(SOURCE)
    upstream_id = str(raw["id"])
    issuer = str(state.get("issuer") or "").rsplit("/", 1)[-1] or None
    notes: list[str] = []
    unmapped: list[str] = []

    status = mapping["statuses"].get(state.get("status"))
    if status is None:
        unmapped.append(f"status: {state.get('status')}")
    network = mapping["networks"].get(state.get("network"))
    if network is None:
        unmapped.append(f"network: {state.get('network')}")
    upstream_program = state.get("program")
    program = mapping["card_programs"].get(upstream_id) or mapping["programs"].get(upstream_program)
    if program is None:
        unmapped.append(f"reward program: {upstream_program}")
    cobrand = str(upstream_program or "").startswith("global/")

    fee = state.get("annual_fee")
    annual = _money(fee)
    first_year = None
    if isinstance(fee, dict) and annual is not None:
        first_year = 0 if fee.get("first_year_waived") else annual
    fx = state.get("fx_fee_bps")
    fx_bps = 0 if fx == "none" else fx if isinstance(fx, int) else None

    base, earn, earn_unmapped = _earn(state, mapping, cobrand)
    unmapped += earn_unmapped
    as_of = _latest_access(raw, applied)
    bonus = _bonus(state, program, as_of, mapping, notes, unmapped)

    initial = parse_date(raw["initial"].get("effective"))
    if applied:
        last = applied[-1]
        notes.append(
            f"history: {len(applied)} dated changes since {initial}; latest "
            f"{_event_date(last.get('effective'))} ({last.get('key')})"
        )
    urls = [
        str(s["url"])
        for block in [raw["initial"], *applied]
        for s in block.get("sources") or []
        if s.get("type") == "primary" and s.get("url")
    ]
    official = plain_url((state.get("links") or {}).get("official"))
    sources = source_urls(list(dict.fromkeys([*([official] if official else []), *urls])), notes)
    name = (state.get("name") or {}).get("en") or upstream_id

    snapshot = UpstreamSnapshot(
        ref=f"{SOURCE}@{commit_sha[:12]}:{rel_path}",
        name=clean_name(str(name)),
        issuer=issuer,
        network=network,
        card_kind=CardKind.PERSONAL,
        status=CardStatus(status) if status else None,
        annual_fee_cents=annual,
        first_year_fee_cents=first_year,
        fx_fee_bps=fx_bps,
        program=program,
        base_multiplier=base,
        earn=earn,
        signup_bonus=bonus,
        public_url=official,
        last_verified=as_of,
        sources=sources,
        notes=notes,
        unmapped=unmapped,
    )
    return AdapterRecord(
        upstream_id=upstream_id,
        issuer=issuer,
        proposed_slug=f"{issuer}-{Path(rel_path).stem}",
        snapshot=snapshot,
    )
