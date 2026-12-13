"""`carddata seed` against the Postgres test database (skipped if it isn't running)."""

from __future__ import annotations

import asyncio
import os
from collections.abc import Iterator
from datetime import date
from decimal import Decimal
from typing import Any

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import create_async_engine

from app.db.base import Base
from app.models import (
    Card,
    CardFee,
    CardPointAward,
    DataAttribution,
    DataChangelog,
    EarnRule,
    IssuerRule,
    PointPoolingRule,
    RewardProgram,
    TransferPartner,
)
from carddata.catalog import load_catalog, load_drafts, write_card
from carddata.models import MatchType, PointAward, ResetBasis
from carddata.notices import write_notices
from carddata.paths import REPO_ROOT, DataPaths
from carddata.review import promote, write_promotion
from carddata.seed import SeedError, seed

URL = os.environ.get(
    "TEST_DATABASE_URL", "postgresql+asyncpg://rp:rp_dev_password@127.0.0.1:5432/rewards_test"
)
CHASE_URL = "https://creditcards.chase.com/cash-back-credit-cards/freedom/flex"


async def _reachable() -> bool:
    engine = create_async_engine(URL)
    try:
        async with asyncio.timeout(3), engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
        return True
    except Exception:
        return False
    finally:
        await engine.dispose()


@pytest.fixture(scope="module")
def database() -> str:
    if not asyncio.run(_reachable()):
        if os.environ.get("REQUIRE_DB") == "1":
            pytest.fail(f"test database not reachable: {URL}")
        pytest.skip("Postgres test database not reachable (run `pnpm db:up`)")
    cfg = Config(str(REPO_ROOT / "apps" / "api" / "alembic.ini"))
    cfg.attributes["database_url"] = URL
    cfg.attributes["configure_logger"] = False
    command.upgrade(cfg, "head")
    return URL


async def _truncate() -> None:
    engine = create_async_engine(URL)
    tables = ", ".join(f'"{t.name}"' for t in Base.metadata.sorted_tables)
    async with engine.begin() as conn:
        await conn.execute(text(f"TRUNCATE {tables} RESTART IDENTITY CASCADE"))
    await engine.dispose()


async def _count(model: object, *where: object) -> int:
    engine = create_async_engine(URL)
    async with engine.connect() as conn:
        n = (await conn.execute(select(func.count()).select_from(model).where(*where))).scalar_one()  # type: ignore[arg-type]
    await engine.dispose()
    return int(n)


@pytest.fixture
def verified(imported: DataPaths, database: str) -> Iterator[DataPaths]:
    asyncio.run(_truncate())
    write_notices(imported)
    path, draft = load_drafts(imported)["chase-freedom-flex"]
    write_promotion(
        imported,
        promote(draft, None, load_catalog(imported), [CHASE_URL], date(2026, 12, 12)),
        path,
    )
    yield imported
    asyncio.run(_truncate())


def test_seed_is_idempotent(verified: DataPaths) -> None:
    first = asyncio.run(seed(verified, URL))
    assert first.cards == 1
    counts = [
        asyncio.run(_count(m)) for m in (Card, EarnRule, CardFee, RewardProgram, DataAttribution)
    ]
    second = asyncio.run(seed(verified, URL))
    assert second.rows_inserted == 0
    assert [
        asyncio.run(_count(m)) for m in (Card, EarnRule, CardFee, RewardProgram, DataAttribution)
    ] == counts
    assert counts[4] == 3  # attributions from the manifest


def test_changelog_is_loaded_once_and_waits_for_unseeded_cards(verified: DataPaths) -> None:
    verified.changelog.write_text(
        "entries:\n"
        "  - date: '2026-12-12'\n"
        "    card: chase-freedom-flex\n"
        "    summary: 'dining rate changed: 3x -> 4x'\n"
        "  - date: '2026-12-12'\n"
        "    summary: 'New category: EV charging'\n"
        "  - date: '2026-12-13'\n"
        "    card: chase-sapphire-preferred\n"
        "    summary: 'travel credit added'\n",
        encoding="utf-8",
    )
    first = asyncio.run(seed(verified, URL))
    assert (first.changelog_inserted, first.changelog_skipped) == (2, 1)
    second = asyncio.run(seed(verified, URL))
    assert second.changelog_inserted == 0
    assert asyncio.run(_count(DataChangelog)) == 2
    card_entries = asyncio.run(_count(DataChangelog, DataChangelog.card_id.is_not(None)))
    assert card_entries == 1
    # Once the card exists (here: drafts), its waiting entry is loaded.
    third = asyncio.run(seed(verified, URL, include_drafts=True))
    assert third.changelog_inserted == 1
    assert asyncio.run(_count(DataChangelog)) == 3


def test_drafts_only_with_flag(verified: DataPaths) -> None:
    asyncio.run(seed(verified, URL))
    assert asyncio.run(_count(Card)) == 1
    report = asyncio.run(seed(verified, URL, include_drafts=True))
    assert report.cards > 1
    assert asyncio.run(_count(Card, Card.data_status == "needs_review")) == report.cards - 1


def test_closing_a_row_is_allowed_but_in_place_changes_are_not(verified: DataPaths) -> None:
    asyncio.run(seed(verified, URL))
    path = verified.cards / "chase" / "chase-freedom-flex.yaml"
    card = load_catalog(verified).cards["chase-freedom-flex"]

    dining = next(i for i, e in enumerate(card.earn) if e.match.category == "dining")
    closed = card.earn[dining].model_copy(update={"valid_to": date(2027, 1, 1)})
    newer = card.earn[dining].model_copy(
        update={"valid_from": date(2027, 1, 1), "multiplier": Decimal(4)}
    )
    earn = [*card.earn[:dining], closed, *card.earn[dining + 1 :], newer]
    write_card(card.model_copy(update={"earn": earn}), path)
    report = asyncio.run(seed(verified, URL))
    assert (report.rows_closed, report.rows_inserted) == (1, 1)

    tampered = [
        e.model_copy(update={"multiplier": Decimal(9)}) if e.match.category == "drugstores" else e
        for e in earn
    ]
    write_card(card.model_copy(update={"earn": tampered}), path)
    with pytest.raises(SeedError, match="changed in place"):
        asyncio.run(seed(verified, URL))


def test_same_day_correction_can_drop_a_row(verified: DataPaths) -> None:
    asyncio.run(seed(verified, URL))
    path = verified.cards / "chase" / "chase-freedom-flex.yaml"
    card = load_catalog(verified).cards["chase-freedom-flex"]
    assert card.last_verified_on is not None
    base = next(e for e in card.earn if e.match.type.value == "base")
    extra = base.model_copy(
        update={
            "match": base.match.model_copy(update={"type": MatchType.CATEGORY, "category": "gas"}),
            "multiplier": Decimal(2),
            "valid_from": card.last_verified_on,
        }
    )
    write_card(card.model_copy(update={"earn": [*card.earn, extra]}), path)
    asyncio.run(seed(verified, URL))
    with_extra = asyncio.run(_count(EarnRule))

    # Fixing the same verification: the row dated on the verification day may be dropped.
    write_card(card, path)
    report = asyncio.run(seed(verified, URL))
    assert asyncio.run(_count(EarnRule)) == with_extra - 1
    assert report.rows_replaced >= 1


async def _rows(statement: Any) -> list[Any]:
    engine = create_async_engine(URL)
    async with engine.connect() as conn:
        rows = list((await conn.execute(statement)).all())
    await engine.dispose()
    return rows


def test_seeds_planning_data(verified: DataPaths) -> None:
    """Point awards, household pooling, household sharing, transfer partners, rule sources."""
    path = verified.cards / "chase" / "chase-freedom-flex.yaml"
    card = load_catalog(verified).cards["chase-freedom-flex"]
    award = PointAward(
        id="anniversary-points", name="Anniversary points", program="chase-ur-cash",
        points=3000, reset_basis=ResetBasis.CARDMEMBER_YEAR, valid_from=date(2026, 12, 12),
    )  # fmt: skip
    pooling = [p.model_copy(update={"household": True}) for p in card.pooling]
    write_card(card.model_copy(update={"point_awards": [award], "pooling": pooling}), path)
    asyncio.run(seed(verified, URL))

    awards = asyncio.run(_rows(select(CardPointAward.key, CardPointAward.points)))
    assert awards == [("anniversary-points", 3000)]
    assert asyncio.run(_rows(select(PointPoolingRule.household))) == [(True,)] * len(pooling)
    ur = asyncio.run(
        _rows(
            select(RewardProgram.household_sharing_scope, RewardProgram.household_sharing).where(
                RewardProgram.slug == "chase-ur"
            )
        )
    )
    assert ur[0][0] == "household"
    assert ur[0][1]["sources"]
    catalog = load_catalog(verified)
    plain = [t for t in catalog.transfer_partners.transfer_partners if not t.requires_any]
    assert asyncio.run(_count(TransferPartner)) == len(plain) > 0
    sources = asyncio.run(
        _rows(select(IssuerRule.source_ids).where(IssuerRule.slug == "chase-5-24"))
    )
    assert len(sources[0][0]) == 3
    # Idempotent.
    report = asyncio.run(seed(verified, URL))
    assert report.rows_inserted == 0
    assert asyncio.run(_count(CardPointAward)) == 1
