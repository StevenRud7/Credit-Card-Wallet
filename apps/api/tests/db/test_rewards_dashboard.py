"""GET /rewards/summary and /rewards/missed on Postgres: real spending scored by the engine."""

from __future__ import annotations

from collections.abc import AsyncIterator, Callable
from datetime import date
from decimal import Decimal

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models import Card, CardFee, Category, EarnRule
from app.models.enums import BaseOrBonus, DataStatus, EarnMatchType
from app.services.dashboard import default_range
from app.services.dev_seed import seed_dev_user
from tests.db.conftest import Catalog, make_catalog

LONG_AGO = date(2000, 1, 1)


async def _card(session: AsyncSession, cat: Catalog, slug: str, rules: list[tuple]) -> None:  # type: ignore[type-arg]
    card = Card(
        slug=slug,
        name=slug.replace("-", " ").title(),
        issuer_id=cat.card.issuer_id,
        network_id=cat.card.network_id,
        program_id=cat.program.id,
        color="#123456",
        data_status=DataStatus.VERIFIED,
        last_verified_on=LONG_AGO,
    )
    session.add(card)
    await session.flush()
    session.add(CardFee(card_id=card.id, annual_fee_cents=0, valid_from=LONG_AGO))
    for match, mult, category_id in rules:
        session.add(
            EarnRule(
                card_id=card.id,
                base_or_bonus=BaseOrBonus.BASE
                if match is EarnMatchType.BASE
                else BaseOrBonus.BONUS,
                multiplier=Decimal(mult),
                match_type=match,
                category_id=category_id,
                valid_from=LONG_AGO,
            )
        )


@pytest.fixture
async def client(
    app_factory: Callable[..., FastAPI],
    session: AsyncSession,
    sessionmaker: async_sessionmaker[AsyncSession],
) -> AsyncIterator[httpx.AsyncClient]:
    cat = await make_catalog(session)
    groceries = Category(slug="groceries", name="Groceries")
    session.add(groceries)
    await session.flush()
    await _card(
        session,
        cat,
        "dining-card",
        [(EarnMatchType.CATEGORY, "3", cat.category.id), (EarnMatchType.BASE, "1", None)],
    )
    await _card(session, cat, "flat-card", [(EarnMatchType.BASE, "2", None)])
    await session.commit()
    await seed_dev_user(session)
    app = app_factory(auth_mode="dev_local")
    app.state.sessionmaker = sessionmaker
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as c:
        yield c


async def _spend(client: httpx.AsyncClient) -> dict[str, str]:
    ids: dict[str, str] = {}
    for slug in ("dining-card", "flat-card"):
        resp = await client.post(
            "/api/v1/wallet/cards", json={"card_slug": slug, "opened_on": "2024-01-01"}
        )
        assert resp.status_code == 201, resp.text
        ids[slug] = resp.json()["id"]
    # Points are worth 1.25 cents.
    rows = [
        # Dining on the flat card: 2x = 250; the dining card's 3x = 375 -> missed 125.
        ("2026-11-05", 10000, "dining", "flat-card", "purchase"),
        # Groceries on the dining card: 1x = 62.5; flat 2x = 125 -> missed 62.5.
        ("2026-11-10", 5000, "groceries", "dining-card", "purchase"),
        ("2026-12-01", 4000, "dining", "dining-card", "purchase"),
        # No card recorded: earns 0; flat 2x = 50 -> missed 50.
        ("2026-12-02", 2000, "groceries", None, "purchase"),
        # A refund reverses 3x: -37.5.
        ("2026-12-03", 1000, "dining", "dining-card", "refund"),
    ]
    for on, amount, category, card, kind in rows:
        resp = await client.post(
            "/api/v1/transactions",
            json={
                "occurred_on": on,
                "amount_cents": amount,
                "merchant_text": f"Shop {category}",
                "category_slug": category,
                "user_card_id": ids[card] if card else None,
                "kind": kind,
            },
        )
        assert resp.status_code == 201, resp.text
    return ids


def _figures(group: dict[str, object]) -> tuple[object, ...]:
    return tuple(
        group[k]
        for k in (
            "spend_cents",
            "earned_cents",
            "optimal_cents",
            "missed_cents",
            "transaction_count",
        )
    )


async def test_summary_by_month_category_and_card(client: httpx.AsyncClient) -> None:
    ids = await _spend(client)
    resp = await client.get("/api/v1/rewards/summary?from=2026-10-01&to=2026-12-31")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["group_by"] == "month"
    assert _figures(body["totals"]) == (20000, 425, 663, 238, 5)
    assert body["unknown_card_count"] == 1
    # Every month in the range, in order (October has no spending).
    assert [(g["key"], g["label"]) for g in body["groups"]] == [
        ("2026-10", "Oct 2026"),
        ("2026-11", "Nov 2026"),
        ("2026-12", "Dec 2026"),
    ]
    assert [_figures(g) for g in body["groups"]] == [
        (0, 0, 0, 0, 0),
        (15000, 313, 500, 188, 2),
        (5000, 113, 163, 50, 3),
    ]

    by_category = (
        await client.get("/api/v1/rewards/summary?from=2026-11-01&to=2026-12-31&group_by=category")
    ).json()["groups"]
    assert [(g["key"], g["earned_cents"], g["missed_cents"]) for g in by_category] == [
        ("dining", 363, 125),
        ("groceries", 63, 113),
    ]

    by_card = (
        await client.get("/api/v1/rewards/summary?from=2026-11-01&to=2026-12-31&group_by=card")
    ).json()["groups"]
    assert [(g["key"], g["label"], g["earned_cents"], g["missed_cents"]) for g in by_card] == [
        (ids["flat-card"], "Flat Card", 250, 125),
        (ids["dining-card"], "Dining Card", 175, 63),
        ("unknown", "Card not recorded", 0, 50),
    ]
    assert by_card[0]["color"] == "#123456"


async def test_missed_lists_the_biggest_first(client: httpx.AsyncClient) -> None:
    ids = await _spend(client)
    body = (await client.get("/api/v1/rewards/missed?from=2026-11-01&to=2026-12-31")).json()
    assert (body["total_missed_cents"], body["missed_count"]) == (238, 3)
    items = body["items"]
    assert [(i["occurred_on"], i["missed_cents"]) for i in items] == [
        ("2026-11-05", 125),
        ("2026-11-10", 63),
        ("2026-12-02", 50),
    ]
    top = items[0]
    assert top["card"]["id"] == ids["flat-card"]
    assert top["best_card"]["id"] == ids["dining-card"]
    assert (top["earned_cents"], top["optimal_cents"]) == (250, 375)
    assert top["reasons"][0] == "3x on Dining"
    assert items[2]["card"] is None
    assert items[2]["best_card"]["id"] == ids["flat-card"]

    limited = (
        await client.get("/api/v1/rewards/missed?from=2026-11-01&to=2026-12-31&limit=1")
    ).json()
    assert (len(limited["items"]), limited["missed_count"]) == (1, 3)


async def test_ranges_are_validated_and_default(client: httpx.AsyncClient) -> None:
    backwards = await client.get("/api/v1/rewards/summary?from=2026-12-01&to=2026-11-01")
    assert backwards.status_code == 422
    too_long = await client.get("/api/v1/rewards/missed?from=2020-01-01&to=2026-12-01")
    assert too_long.status_code == 422
    assert "three years" in too_long.json()["detail"]
    default = await client.get("/api/v1/rewards/summary")
    assert default.status_code == 200
    assert len(default.json()["groups"]) == 6


def test_default_range_is_six_months() -> None:
    assert default_range(date(2026, 12, 13)) == (date(2026, 7, 1), date(2026, 12, 13))
    assert default_range(date(2027, 3, 2)) == (date(2026, 10, 1), date(2027, 3, 2))
