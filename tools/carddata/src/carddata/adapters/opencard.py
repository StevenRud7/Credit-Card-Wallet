"""opencard-db adapter (data CC BY 4.0). Reads data/us/*.json; US personal cards only.

Read fields: id, name, issuer_id, network, segment, status, annual_fee, fx_fee, rewards,
signup_bonus, official_url, sources, last_verified. Never read: image, bin_hints, apr.
"""

from __future__ import annotations

import json
import re
from collections.abc import Iterator
from pathlib import Path
from typing import Any

from carddata.adapters import AdapterRecord
from carddata.adapters.common import (
    clean_name,
    dollars_to_cents,
    parse_date,
    plain_url,
    source_urls,
    to_decimal,
)
from carddata.mappings import LabelClassifier, category_parents, load_mapping
from carddata.models import (
    BonusReward,
    CardKind,
    CardStatus,
    SignupBonus,
    UpstreamEarn,
    UpstreamSnapshot,
)

SOURCE = "opencard"
DAYS_PER_MONTH = 30


def _program(currency: str | None, issuer: str, rules: list[dict[str, Any]]) -> str | None:
    if not currency:
        return None
    for rule in rules:
        matches = re.fullmatch(rule["currency"], currency) or rule["currency"] == currency
        if matches and rule.get("issuer") in (None, issuer):
            return str(rule["program"])
    return None


def _bonus(raw: dict[str, Any] | None, program: str | None, notes: list[str]) -> SignupBonus | None:
    if not raw or raw.get("amount") in (None, 0):
        return None
    unit = str(raw.get("unit") or "").lower()
    as_of = parse_date(raw.get("as_of"))
    spend = dollars_to_cents(raw.get("spend_required"))
    months = raw.get("months")
    if as_of is None or spend is None or not isinstance(months, int):
        notes.append("sign-up bonus missing date, spend or months")
        return None
    if unit in ("points", "miles"):
        reward = BonusReward(points=int(raw["amount"]), program=program)
    elif re.search(r"point|mile|avios", unit) and program is not None:
        notes.append(f"bonus unit {raw.get('unit')!r} treated as points of {program}")
        reward = BonusReward(points=int(raw["amount"]), program=program)
    elif unit in ("usd", "usd cash back", "usd statement credit", "cash_bonus", "cashback"):
        cents = dollars_to_cents(raw["amount"])
        if cents is None:
            return None
        reward = BonusReward(cents=cents)
    else:
        notes.append(f"sign-up bonus unit {raw.get('unit')!r} not mapped")
        return None
    notes.append(f"bonus window {months} months converted to {months * DAYS_PER_MONTH} days")
    return SignupBonus(
        reward=reward,
        min_spend_cents=spend,
        window_days=months * DAYS_PER_MONTH,
        eligibility_notes=raw.get("description"),
        valid_from=as_of,
    )


def read(checkout: Path, commit_sha: str) -> Iterator[AdapterRecord]:
    mapping = load_mapping(SOURCE)
    classifier = LabelClassifier.from_mapping(mapping["labels"], category_parents())
    for path in sorted((checkout / "data" / "us").glob("*.json")):
        raw: dict[str, Any] = json.loads(path.read_text(encoding="utf-8"))
        if raw.get("segment") != "personal" or raw.get("country") != "us":
            continue
        record = _record(
            raw, path.relative_to(checkout).as_posix(), commit_sha, mapping, classifier
        )
        if record is not None:
            yield record


def _record(
    raw: dict[str, Any],
    rel_path: str,
    commit_sha: str,
    mapping: dict[str, Any],
    classifier: LabelClassifier,
) -> AdapterRecord | None:
    upstream_id = str(raw["id"])
    issuer = str(raw.get("issuer_id") or "") or None
    notes: list[str] = []
    unmapped: list[str] = []

    status_raw = raw.get("status")
    status = mapping["statuses"].get(status_raw)
    if status is None:
        unmapped.append(f"status: {status_raw}")
    network = mapping["networks"].get(raw.get("network"))
    if network is None:
        unmapped.append(f"network: {raw.get('network')}")

    rewards = raw.get("rewards") or {}
    currency = rewards.get("currency")
    program = _program(currency, issuer or "", mapping["programs"])
    if program is None and currency not in (None, "none"):
        unmapped.append(f"reward currency: {currency}")

    fee = raw.get("annual_fee") or {}
    fx = raw.get("fx_fee") or {}
    fx_percent = to_decimal(fx.get("percent"))
    base = to_decimal((rewards.get("base_rate") or {}).get("points_per_dollar"))

    earn: list[UpstreamEarn] = []
    exclusions: list[str] = []
    for cat in rewards.get("categories") or []:
        label = str(cat.get("label") or "")
        multiplier = to_decimal(cat.get("points_per_dollar"))
        if multiplier is None:
            unmapped.append(f"earn rate without multiplier: {label}")
            continue
        result = classifier.classify(label)
        exclusions += result.exclusions
        cap = cat.get("cap") or None
        cap_cents = dollars_to_cents(cap.get("amount")) if cap else None
        cap_period = None
        if cap:
            period_raw = cap.get("period")
            cap_period = mapping["cap_periods"].get(period_raw)
            if cap_period is None and period_raw in mapping["cap_period_notes"]:
                cap_period = mapping["cap_period_notes"][period_raw]["period"]
                result.notes.append(mapping["cap_period_notes"][period_raw]["note"])
            if cap_period is None:
                unmapped.append(f"cap period {period_raw!r} on {label!r}")
        if result.report:
            unmapped.append(f"earn {multiplier}x {label!r}: {result.report}")
        targets = result.targets + (["activation"] if result.requires_activation else [])
        earn.append(
            UpstreamEarn(
                label=label,
                multiplier=multiplier,
                targets=[] if result.report else targets,
                cap_cents=cap_cents,
                cap_period=cap_period,
                note="; ".join(result.notes) or None,
            )
        )

    bonus = _bonus(raw.get("signup_bonus"), program, notes)
    last_verified = parse_date(raw.get("last_verified"))
    snapshot = UpstreamSnapshot(
        ref=f"{SOURCE}@{commit_sha[:12]}:{rel_path}",
        name=clean_name(str(raw.get("name") or upstream_id)),
        issuer=issuer,
        network=network,
        card_kind=CardKind.PERSONAL,
        status=CardStatus(status) if status else None,
        annual_fee_cents=dollars_to_cents(fee.get("amount")),
        first_year_fee_cents=dollars_to_cents(fee.get("first_year")),
        fx_fee_bps=int(fx_percent * 100) if fx_percent is not None else None,
        program=program,
        base_multiplier=base,
        earn=earn,
        signup_bonus=bonus,
        public_url=plain_url(raw.get("official_url")),
        last_verified=last_verified,
        sources=source_urls(raw.get("sources"), notes),
        unmapped=unmapped,
    )
    if raw.get("discontinued_date"):
        disc = parse_date(raw["discontinued_date"])
        if disc:
            notes.append(f"discontinued on {disc}")
    return AdapterRecord(
        upstream_id=upstream_id,
        issuer=issuer,
        proposed_slug=upstream_id.removeprefix("us-"),
        snapshot=snapshot.model_copy(
            update={"exclusions": sorted(set(exclusions)), "notes": notes}
        ),
    )
