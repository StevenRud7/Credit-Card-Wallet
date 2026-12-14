"""GET /rewards/best-card on Postgres: rankings with caps used so far, merchant coding and
exclusions."""

from __future__ import annotations

from collections.abc import AsyncIterator, Callable
from datetime import date
from decimal import Decimal

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models import (
    CapGroup,
    Card,
    CardCategoryExclusion,
    CardFee,
    Category,
    EarnRule,
    Merchant,
    MerchantCardCoding,
)
from app.models.enums import (
    BaseOrBonus,
    CapPeriod,
    CodingStatus,
    DataStatus,
    EarnMatchType,
    MerchantConfidence,
)
from app.services.dev_seed import seed_dev_user
from tests.db.conftest import Catalog, make_catalog

LONG_AGO = date(2000, 1, 1)


async def _card(session: AsyncSession, cat: Catalog, slug: str) -> Card:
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
    return card


def _rule(
    card: Card, match: EarnMatchType, mult: str, category_id: object = None, **extra: object
) -> EarnRule:
    return EarnRule(
        card_id=card.id,
        base_or_bonus=BaseOrBonus.BASE if match is EarnMatchType.BASE else BaseOrBonus.BONUS,
        multiplier=Decimal(mult),
        match_type=match,
        category_id=category_id,
        valid_from=LONG_AGO,
        **extra,
    )


@pytest.fixture
async def client(
    app_factory: Callable[..., FastAPI],
    session: AsyncSession,
    sessionmaker: async_sessionmaker[AsyncSession],
) -> AsyncIterator[httpx.AsyncClient]:
    cat = await make_catalog(session)
    groceries = Category(slug="groceries", name="Groceries")
    superstores = Category(slug="superstores", name="Superstores")
    session.add_all([groceries, superstores])
    await session.flush()
    session.add(
        Merchant(
            slug="bigmart",
            name="BigMart",
            default_category_id=superstores.id,
            confidence=MerchantConfidence.MEDIUM,
        )
    )
    dining = await _card(session, cat, "dining-card")
    session.add_all(
        [
            _rule(dining, EarnMatchType.CATEGORY, "3", cat.category.id),
            _rule(dining, EarnMatchType.BASE, "1"),
        ]
    )
    grocery = await _card(session, cat, "grocery-card")
    cap = CapGroup(
        card_id=grocery.id,
        key="g",
        cap_amount_cents=50000,
        period=CapPeriod.MONTH,
        rate_after_cap=Decimal(1),
        valid_from=LONG_AGO,
    )
    session.add(cap)
    await session.flush()
    session.add_all(
        [
            _rule(grocery, EarnMatchType.CATEGORY, "5", groceries.id, cap_group_id=cap.id),
            _rule(grocery, EarnMatchType.BASE, "1"),
            CardCategoryExclusion(
                card_id=grocery.id, category_id=superstores.id, note="Groceries exclude superstores"
            ),
        ]
    )
    flat = await _card(session, cat, "flat-card")
    session.add(_rule(flat, EarnMatchType.BASE, "2"))
    await session.commit()
    await seed_dev_user(session)
    app = app_factory(auth_mode="dev_local")
    app.state.sessionmaker = sessionmaker
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as c:
        yield c


async def _wallet(client: httpx.AsyncClient) -> dict[str, str]:
    ids: dict[str, str] = {}
    for slug in ("dining-card", "grocery-card", "flat-card"):
        resp = await client.post(
            "/api/v1/wallet/cards", json={"card_slug": slug, "opened_on": "2024-01-01"}
        )
        assert resp.status_code == 201, resp.text
        ids[slug] = resp.json()["id"]
    return ids


def _order(body: dict[str, object]) -> list[tuple[str, int]]:
    return [(r["card"]["name"], r["value_cents"]) for r in body["rankings"]]  # type: ignore[attr-defined]


async def test_category_lookup_ranks_with_reasons(client: httpx.AsyncClient) -> None:
    await _wallet(client)
    body = (await client.get("/api/v1/rewards/best-card?category=dining")).json()
    # $100 at 1.25 cents per point: 3x = 375, 2x = 250, 1x = 125.
    assert _order(body) == [("Dining Card", 375), ("Flat Card", 250), ("Grocery Card", 125)]
    top = body["rankings"][0]
    assert (top["cents_per_dollar"], top["effective_multiplier"]) == ("3.8", "3.00")
    assert top["program"] == "Test Points"
    assert top["reasons"][0] == "3x on Dining"
    assert body["merchant"] is None
    assert body["category"] == {"slug": "dining", "name": "Dining"}
    assert body["notes"] == []


async def test_caps_used_so_far_count(client: httpx.AsyncClient) -> None:
    ids = await _wallet(client)
    on = (await client.get("/api/v1/rewards/best-card?category=groceries")).json()["on"]
    resp = await client.post(
        "/api/v1/transactions",
        json={
            "occurred_on": on,
            "amount_cents": 40000,
            "merchant_text": "Grocer",
            "category_slug": "groceries",
            "user_card_id": ids["grocery-card"],
        },
    )
    assert resp.status_code == 201, resp.text
    body = (
        await client.get("/api/v1/rewards/best-card?category=groceries&amount_cents=20000")
    ).json()
    # $100 of cap left at 5x + $100 at 1x = 600 points = 750; flat 2x = 500.
    assert _order(body)[:2] == [("Grocery Card", 750), ("Flat Card", 500)]
    reasons = body["rankings"][0]["reasons"]
    assert "$100 of $500 cap left" in reasons
    assert "then $100 at 1x" in reasons


async def test_merchant_coding_and_exclusions(client: httpx.AsyncClient) -> None:
    await _wallet(client)
    by_merchant = (await client.get("/api/v1/rewards/best-card?merchant=bigmart")).json()
    assert by_merchant["category"]["slug"] == "superstores"
    assert by_merchant["merchant"] == {"slug": "bigmart", "name": "BigMart"}
    assert any("can vary" in n for n in by_merchant["notes"])

    # Calling it groceries doesn't beat the card's superstore exclusion.
    as_groceries = (
        await client.get("/api/v1/rewards/best-card?merchant=bigmart&category=groceries")
    ).json()
    assert _order(as_groceries)[0] == ("Flat Card", 250)
    grocery = next(r for r in as_groceries["rankings"] if r["card"]["name"] == "Grocery Card")
    assert grocery["value_cents"] == 125
    assert "Groceries exclude Superstores" in grocery["reasons"]
    assert any("usually codes as Superstores" in n for n in as_groceries["notes"])


async def test_confirmed_coding_ranks_that_card_by_it(
    client: httpx.AsyncClient, session: AsyncSession
) -> None:
    await _wallet(client)
    merchant = (
        await session.execute(select(Merchant).where(Merchant.slug == "bigmart"))
    ).scalar_one()
    grocery = (await session.execute(select(Card).where(Card.slug == "grocery-card"))).scalar_one()
    groceries = (
        await session.execute(select(Category).where(Category.slug == "groceries"))
    ).scalar_one()
    session.add_all(
        [
            # Confirmed: BigMart codes as groceries on the grocery card.
            MerchantCardCoding(
                merchant_id=merchant.id,
                card_id=grocery.id,
                observed_category_id=groceries.id,
                report_count=3,
                status=CodingStatus.CONFIRMED,
            ),
            # A merely reported network coding is ignored.
            MerchantCardCoding(
                merchant_id=merchant.id,
                network_id=grocery.network_id,
                observed_category_id=groceries.id,
                report_count=1,
                status=CodingStatus.REPORTED,
            ),
        ]
    )
    await session.commit()

    body = (await client.get("/api/v1/rewards/best-card?merchant=bigmart")).json()
    # 5x on $100 at 1.25 cents = $6.25, ahead of Flat's 2x ($2.50).
    assert _order(body)[0] == ("Grocery Card", 625)
    top = body["rankings"][0]
    assert top["reasons"][0] == "Confirmed coding with this card: on Groceries"
    assert all("Confirmed" not in " ".join(r["reasons"]) for r in body["rankings"][1:])

    # A category the user picks themselves isn't overridden.
    picked = (await client.get("/api/v1/rewards/best-card?merchant=bigmart&category=dining")).json()
    assert _order(picked)[0] == ("Dining Card", 375)


async def test_errors_and_empty_wallet(client: httpx.AsyncClient) -> None:
    assert (await client.get("/api/v1/rewards/best-card")).status_code == 422
    assert (await client.get("/api/v1/rewards/best-card?merchant=nope")).status_code == 422
    assert (await client.get("/api/v1/rewards/best-card?category=nope")).status_code == 422
    bad_amount = await client.get("/api/v1/rewards/best-card?category=dining&amount_cents=0")
    assert bad_amount.status_code == 422
    empty = (await client.get("/api/v1/rewards/best-card?category=dining")).json()
    assert empty["rankings"] == []
    assert "Add the cards you hold" in empty["notes"][0]
