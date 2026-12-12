"""`carddata build`: compile the verified catalog into card-data/dist/catalog.json.

Only cards in catalog/cards/ (verified or retired) are included; drafts never are.
The output carries an `attributions` block (PROJECT_BRIEF.md 9.6).
"""

from __future__ import annotations

import json
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

from carddata import clock
from carddata.catalog import load_catalog
from carddata.models import DataStatus, Priority
from carddata.notices import attributions_block
from carddata.paths import DataPaths

SCHEMA_VERSION = 1


def build(paths: DataPaths) -> Path:
    catalog = load_catalog(paths)
    valuations = {v.program: v for v in catalog.valuations.valuations}

    def dump(model: Any) -> Any:
        return model.model_dump(mode="json", exclude_none=True)

    payload: dict[str, Any] = {
        "schema_version": SCHEMA_VERSION,
        "generated_at": datetime.now(UTC).replace(microsecond=0).isoformat(),
        "attributions": attributions_block(paths),
        "issuers": [dump(i) for i in catalog.issuers.issuers],
        "networks": [dump(n) for n in catalog.networks.networks],
        "programs": [
            dump(p) | {"valuation": dump(valuations[p.slug]) if p.slug in valuations else None}
            for p in catalog.programs.programs
        ],
        "categories": [dump(c) for c in catalog.categories.categories],
        "issuer_rules": [dump(r) for r in catalog.issuer_rules.rules],
        "transfer_partners": [dump(t) for t in catalog.transfer_partners.transfer_partners],
        "product_change_paths": [
            dump(p) for p in catalog.product_change_paths.product_change_paths
        ],
        "rotating": [dump(r) for r in catalog.rotating.values()],
        "merchants": [dump(m) for f in catalog.merchants.values() for m in f.merchants],
        "cards": [
            dump(card)
            for _, card in sorted(catalog.cards.items())
            if card.data_status in (DataStatus.VERIFIED, DataStatus.RETIRED)
        ],
    }
    paths.dist.mkdir(parents=True, exist_ok=True)
    out = paths.dist / "catalog.json"
    out.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8", newline="\n")
    return out


def stale_cards(
    paths: DataPaths, days: int | None, today: date | None = None
) -> list[tuple[str, date | None, int]]:
    """Verified cards not re-verified within `days` (default: weekly for top, monthly otherwise)."""
    today = today or clock.today()
    out: list[tuple[str, date | None, int]] = []
    for slug, card in sorted(load_catalog(paths).cards.items()):
        if card.data_status is not DataStatus.VERIFIED:
            continue
        limit = days if days is not None else (7 if card.priority is Priority.TOP else 30)
        if card.last_verified_on is None or card.last_verified_on < today - timedelta(days=limit):
            out.append((slug, card.last_verified_on, limit))
    return out
