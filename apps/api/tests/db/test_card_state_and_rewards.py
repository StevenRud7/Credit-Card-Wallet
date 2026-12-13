"""Rotating activations, choice picks, point-value overrides, and scoring real transactions
(portal bookings included) with the engine, on Postgres."""

from __future__ import annotations

from collections.abc import AsyncIterator, Callable
from datetime import UTC, date, datetime
from decimal import Decimal

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models import (
    CapGroup,
    Card,
    CardFee,
    Category,
    ChoiceCategoryOption,
    EarnRule,
    RewardProgram,
    RotatingCalendar,
    User,
)
from app.models.enums import (
    BaseOrBonus,
    CapPeriod,
    ChangeFrequency,
    DataStatus,
    EarnMatchType,
    ProgramKind,
)
from app.services.dev_seed import seed_dev_user
from app.services.rewards import score_user
from tests.db.conftest import Catalog, make_catalog

TODAY = datetime.now(UTC).date()
YEAR, QUARTER = TODAY.year, (TODAY.month - 1) // 3 + 1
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
        last_verified_on=TODAY,
    )
    session.add(card)
    await session.flush()
    session.add(CardFee(card_id=card.id, annual_fee_cents=0, valid_from=LONG_AGO))
    return card


def _rule(card: Card, match: EarnMatchType, mult: str, **extra: object) -> EarnRule:
    return EarnRule(
        card_id=card.id,
        base_or_bonus=BaseOrBonus.BASE if match is EarnMatchType.BASE else BaseOrBonus.BONUS,
        multiplier=Decimal(mult),
        match_type=match,
        valid_from=LONG_AGO,
        **extra,
    )


@pytest.fixture
async def setup(session: AsyncSession) -> Catalog:
    cat = await make_catalog(session)
    groceries = Category(slug="groceries", name="Groceries")
    travel = Category(slug="travel_general", name="Travel")
    session.add_all([groceries, travel])
    await session.flush()
    hotels = Category(slug="hotels", name="Hotels", parent_id=travel.id)
    cash = RewardProgram(
        slug="cash", name="Cash back", kind=ProgramKind.CASH, default_cpp=Decimal(1)
    )
    session.add_all([hotels, cash])
    await session.flush()

    rot = await _card(session, cat, "rotating-card")
    cap = CapGroup(
        card_id=rot.id,
        key="q5",
        cap_amount_cents=150000,
        period=CapPeriod.QUARTER,
        rate_after_cap=Decimal(1),
        valid_from=LONG_AGO,
    )
    session.add(cap)
    await session.flush()
    session.add_all(
        [
            _rule(rot, EarnMatchType.ROTATING, "5", cap_group_id=cap.id, requires_activation=True),
            _rule(rot, EarnMatchType.BASE, "1"),
            RotatingCalendar(
                card_id=rot.id,
                year=YEAR,
                quarter=QUARTER,
                category_ids=[cat.category.id],
                merchant_ids=[],
            ),
        ]
    )
    choice = await _card(session, cat, "choice-card")
    session.add_all(
        [
            _rule(choice, EarnMatchType.CHOICE, "3"),
            _rule(choice, EarnMatchType.BASE, "1"),
            ChoiceCategoryOption(
                card_id=choice.id,
                category_ids=[cat.category.id, groceries.id],
                change_frequency=ChangeFrequency.MONTHLY,
            ),
        ]
    )
    auto = await _card(session, cat, "auto-card")
    monthly = CapGroup(
        card_id=auto.id,
        key="cycle",
        cap_amount_cents=50000,
        period=CapPeriod.MONTH,
        rate_after_cap=Decimal(1),
        valid_from=LONG_AGO,
    )
    session.add(monthly)
    await session.flush()
    session.add_all(
        [
            _rule(auto, EarnMatchType.CHOICE, "5", cap_group_id=monthly.id),
            _rule(auto, EarnMatchType.BASE, "1"),
            ChoiceCategoryOption(
                card_id=auto.id,
                category_ids=[cat.category.id, groceries.id],
                change_frequency=ChangeFrequency.AUTOMATIC,
            ),
        ]
    )
    portal = await _card(session, cat, "portal-card")
    session.add_all(
        [
            _rule(portal, EarnMatchType.PORTAL, "10", category_id=hotels.id),
            _rule(portal, EarnMatchType.BASE, "2"),
        ]
    )
    await session.commit()
    return cat


@pytest.fixture
async def client(
    app_factory: Callable[..., FastAPI],
    session: AsyncSession,
    sessionmaker: async_sessionmaker[AsyncSession],
    setup: Catalog,
) -> AsyncIterator[httpx.AsyncClient]:
    await seed_dev_user(session)
    app = app_factory(auth_mode="dev_local")
    app.state.sessionmaker = sessionmaker
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as c:
        yield c


async def add_card(client: httpx.AsyncClient, slug: str) -> dict[str, object]:
    resp = await client.post(
        "/api/v1/wallet/cards", json={"card_slug": slug, "opened_on": "2024-01-01"}
    )
    assert resp.status_code == 201, resp.text
    body: dict[str, object] = resp.json()
    return body


async def test_rotating_activation(client: httpx.AsyncClient) -> None:
    card = await add_card(client, "rotating-card")
    quarter = card["rotating"][0]  # type: ignore[index]
    assert quarter == {
        "year": YEAR,
        "quarter": QUARTER,
        "categories": ["Dining"],
        "activated": False,
        "activation_deadline": None,
        "current": True,
        "yours": False,
    }
    path = f"/api/v1/wallet/cards/{card['id']}/activations/{YEAR}/{QUARTER}"
    on = await client.put(path)
    assert on.status_code == 200
    assert on.json()["rotating"][0]["activated"] is True
    assert (await client.put(path)).json()["rotating"][0]["activated"] is True  # idempotent
    off = await client.delete(path)
    assert off.json()["rotating"][0]["activated"] is False
    wrong = await client.put(f"/api/v1/wallet/cards/{card['id']}/activations/2001/1")
    assert wrong.status_code == 422
    assert (
        await client.put(f"/api/v1/wallet/cards/{card['id']}/activations/2026/5")
    ).status_code == 422


async def test_choice_category(client: httpx.AsyncClient) -> None:
    card = await add_card(client, "choice-card")
    choice = card["choice"]
    assert choice == {
        "options": [
            {"slug": "dining", "name": "Dining"},
            {"slug": "groceries", "name": "Groceries"},
        ],
        "selected": None,
        "change_frequency": "monthly",
    }
    path = f"/api/v1/wallet/cards/{card['id']}/choice"
    picked = await client.put(path, json={"category_slug": "groceries"})
    assert picked.json()["choice"]["selected"]["slug"] == "groceries"
    again = await client.put(path, json={"category_slug": "dining"})  # same-day change
    assert again.json()["choice"]["selected"]["slug"] == "dining"
    bad = await client.put(path, json={"category_slug": "hotels"})
    assert bad.status_code == 422
    other = await add_card(client, "rotating-card")
    no_choice = await client.put(
        f"/api/v1/wallet/cards/{other['id']}/choice", json={"category_slug": "dining"}
    )
    assert no_choice.status_code == 422


async def test_valuations(client: httpx.AsyncClient) -> None:
    body = (await client.get("/api/v1/me/valuations")).json()["programs"]
    test_points = next(p for p in body if p["slug"] == "test-points")
    assert test_points["default_cpp"] == "1.25"
    assert test_points["override_cpp"] is None
    assert test_points["effective_cpp"] == "1.25"

    set_ = await client.put("/api/v1/me/valuations", json={"overrides": {"test-points": "2.1"}})
    updated = next(p for p in set_.json()["programs"] if p["slug"] == "test-points")
    assert (updated["override_cpp"], updated["effective_cpp"]) == ("2.1", "2.1")
    cleared = await client.put("/api/v1/me/valuations", json={"overrides": {"test-points": None}})
    assert (
        next(p for p in cleared.json()["programs"] if p["slug"] == "test-points")["effective_cpp"]
        == "1.25"
    )
    for overrides, message in [
        ({"cash": "2"}, "cash back"),
        ({"test-points": "11"}, "between 0 and 10"),
        ({"test-points": "abc"}, "isn't a number"),
        ({"nope": "1"}, "Unknown reward program"),
    ]:
        resp = await client.put("/api/v1/me/valuations", json={"overrides": overrides})
        assert resp.status_code == 422
        assert message in resp.json()["detail"]


async def test_scoring_uses_activations_choices_portal_and_overrides(
    client: httpx.AsyncClient, session: AsyncSession
) -> None:
    rot = await add_card(client, "rotating-card")
    choice = await add_card(client, "choice-card")
    portal = await add_card(client, "portal-card")
    await client.put(
        f"/api/v1/wallet/cards/{choice['id']}/choice", json={"category_slug": "dining"}
    )

    async def tx(card: dict[str, object], category: str, **extra: object) -> None:
        resp = await client.post(
            "/api/v1/transactions",
            json={
                "occurred_on": TODAY.isoformat(),
                "amount_cents": 10000,
                "merchant_text": f"Shop {category}",
                "category_slug": category,
                "user_card_id": card["id"],
            }
            | extra,
        )
        assert resp.status_code == 201, resp.text

    await tx(rot, "dining")
    await tx(choice, "dining")
    await tx(portal, "hotels", via_portal=True)
    await tx(portal, "hotels")
    user_id = (await session.execute(select(User.id))).scalar_one()

    def earned(report: object) -> list[Decimal]:
        return sorted(t.earned_cents for t in report.transactions)  # type: ignore[attr-defined]

    before = await score_user(session, user_id, TODAY)
    # Not activated: rotating dining earns 1x. Choice dining 3x. Portal 10x vs 2x direct.
    assert earned(before.report) == [Decimal(125), Decimal(250), Decimal(375), Decimal(1250)]

    await client.put(f"/api/v1/wallet/cards/{rot['id']}/activations/{YEAR}/{QUARTER}")
    await client.put("/api/v1/me/valuations", json={"overrides": {"test-points": "2"}})
    after = await score_user(session, user_id, TODAY)
    # Activated (5x) and every point now worth 2¢.
    assert earned(after.report) == [Decimal(400), Decimal(600), Decimal(1000), Decimal(2000)]
    assert after.report.missed_cents >= 0


async def test_automatic_top_category(client: httpx.AsyncClient, session: AsyncSession) -> None:
    card = await add_card(client, "auto-card")
    assert card["choice"]["change_frequency"] == "automatic"  # type: ignore[index]
    pick = await client.put(
        f"/api/v1/wallet/cards/{card['id']}/choice", json={"category_slug": "dining"}
    )
    assert pick.status_code == 422
    assert "automatically" in pick.json()["detail"]

    for category, cents in [("dining", 2000), ("groceries", 6000), ("dining", 1000)]:
        resp = await client.post(
            "/api/v1/transactions",
            json={
                "occurred_on": TODAY.replace(day=1).isoformat(),
                "amount_cents": cents,
                "merchant_text": f"Shop {category}",
                "category_slug": category,
                "user_card_id": card["id"],
            },
        )
        assert resp.status_code == 201, resp.text
    user_id = (await session.execute(select(User.id))).scalar_one()
    scored = await score_user(session, user_id, TODAY)
    # Groceries ($60) beat dining ($30) this month: 5x groceries, 1x dining (1.25 cpp).
    assert sorted(t.earned_cents for t in scored.report.transactions) == [
        Decimal("12.5"),
        Decimal(25),
        Decimal(375),
    ]
    auto = next(w for w in scored.wallet if w.id == card["id"])
    assert [s.category for s in auto.choice_selections] == ["groceries"]
