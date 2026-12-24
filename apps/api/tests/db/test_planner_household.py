"""Planner and household API (Postgres): defaults, validation, member isolation, the plan."""

from __future__ import annotations

from collections.abc import AsyncIterator, Callable
from datetime import date, timedelta
from decimal import Decimal
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models import (
    Card,
    CardFee,
    Category,
    EarnRule,
    Issuer,
    IssuerRule,
    SignupBonus,
    Transaction,
    User,
)
from app.models.enums import (
    BaseOrBonus,
    CategorySource,
    DataStatus,
    EarnMatchType,
    IssuerRuleType,
    RuleConfidence,
    TransactionSource,
)
from app.services.dev_seed import DEV_TIMEZONE, seed_dev_user
from app.services.recurring import user_today
from tests.db.conftest import Catalog, make_catalog, make_user

pytestmark = pytest.mark.db

TODAY = user_today(DEV_TIMEZONE)
API = "/api/v1"


async def _card(
    session: AsyncSession, cat: Catalog, slug: str, issuer_id: Any, multiplier: str
) -> Card:
    card = Card(
        slug=slug,
        name=slug.replace("-", " ").title(),
        issuer_id=issuer_id,
        network_id=cat.card.network_id,
        program_id=cat.program.id,
        color="#123456",
        data_status=DataStatus.VERIFIED,
        last_verified_on=TODAY,
    )
    session.add(card)
    await session.flush()
    session.add_all(
        [
            CardFee(card_id=card.id, annual_fee_cents=0, valid_from=date(2000, 1, 1)),
            EarnRule(
                card_id=card.id,
                base_or_bonus=BaseOrBonus.BASE,
                multiplier=Decimal(multiplier),
                match_type=EarnMatchType.BASE,
                valid_from=date(2000, 1, 1),
            ),
        ]
    )
    return card


@pytest.fixture
async def setup(session: AsyncSession) -> Catalog:
    cat = await make_catalog(session)
    other = Issuer(slug="other-bank", name="Other Bank")
    session.add(other)
    await session.flush()
    # The wallet's plain 1x card (Test Bank) and a 2x candidate (Other Bank) with a bonus.
    await _card(session, cat, "plain-card", cat.card.issuer_id, "1")
    double = await _card(session, cat, "other-double", other.id, "2")
    session.add(
        SignupBonus(
            card_id=double.id,
            reward_cents=20000,
            min_spend_cents=50000,
            window_days=90,
            valid_from=date(2000, 1, 1),
        )
    )
    # A 5/24-style rule for Other Bank, as data.
    session.add(
        IssuerRule(
            slug="other-5-24",
            issuer_id=other.id,
            name="Other Bank 5/24",
            rule_type=IssuerRuleType.MAX_NEW_ACCOUNTS_IN_WINDOW,
            params={
                "effect": "no_approval",
                "max_accounts": 4,
                "window": {"months": 24},
                "counts": {"issuers": "all", "card_kinds": ["personal"]},
            },
            scope={"all_issuer_cards": True, "card_kind": "personal"},
            confidence=RuleConfidence.WIDELY_REPORTED,
            explanation="Five new cards in 24 months.",
            data_status=DataStatus.VERIFIED,
        )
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
    await session.commit()
    app = app_factory(auth_mode="dev_local")
    app.state.sessionmaker = sessionmaker
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as c:
        yield c


async def _members(client: httpx.AsyncClient) -> list[dict[str, Any]]:
    resp = await client.get(f"{API}/household/members")
    assert resp.status_code == 200, resp.text
    members: list[dict[str, Any]] = resp.json()["members"]
    return members


async def _add_card(client: httpx.AsyncClient, opened: date, member_id: str | None = None) -> str:
    body: dict[str, Any] = {"card_slug": "plain-card", "opened_on": opened.isoformat()}
    if member_id:
        body["member_id"] = member_id
    resp = await client.post(f"{API}/wallet/cards", json=body)
    assert resp.status_code == 201, resp.text
    card_id: str = resp.json()["id"]
    return card_id


async def _other_member(session: AsyncSession) -> str:
    _, member_id = await make_user(session, "Someone else")
    await session.commit()
    return str(member_id)


async def test_household_add_rename_and_safe_delete(
    client: httpx.AsyncClient, session: AsyncSession
) -> None:
    members = await _members(client)
    assert [(m["name"], m["is_primary"]) for m in members] == [("Me", True)]
    primary = members[0]["id"]

    resp = await client.post(f"{API}/household/members", json={"name": "  Sam  "})
    assert resp.status_code == 201
    sam = resp.json()
    assert sam["name"] == "Sam"
    assert sam["new_cards_24"] == 0

    renamed = await client.patch(f"{API}/household/members/{sam['id']}", json={"name": "Sam R"})
    assert renamed.json()["name"] == "Sam R"
    assert (
        await client.post(f"{API}/household/members", json={"name": "4111111111111111"})
    ).status_code == 422

    # Never the primary member; not while Sam has a card.
    assert (await client.delete(f"{API}/household/members/{primary}")).status_code == 409
    card = await _add_card(client, date(2026, 1, 5), sam["id"])
    blocked = await client.delete(f"{API}/household/members/{sam['id']}")
    assert blocked.status_code == 409
    assert "still has cards" in blocked.json()["detail"]

    # Move the card to the primary member: its spending follows it.
    user_id = (await session.execute(select(User.id))).scalars().first()
    tx = Transaction(
        user_id=user_id,
        member_id=sam["id"],
        user_card_id=card,
        occurred_on=date(2026, 2, 1),
        amount_cents=1000,
        merchant_text="Cafe",
        category_id=await _dining(session),
        category_source=CategorySource.USER,
        source=TransactionSource.MANUAL,
    )
    session.add(tx)
    await session.commit()
    moved = await client.patch(f"{API}/wallet/cards/{card}", json={"member_id": primary})
    assert moved.status_code == 200
    assert moved.json()["member"]["id"] == primary
    await session.refresh(tx)
    assert str(tx.member_id) == primary

    assert (await client.delete(f"{API}/household/members/{sam['id']}")).status_code == 204
    assert len(await _members(client)) == 1


async def _dining(session: AsyncSession) -> Any:
    return (
        await session.execute(select(Category.id).where(Category.slug == "dining"))
    ).scalar_one()


async def test_members_of_another_user_are_not_found(
    client: httpx.AsyncClient, session: AsyncSession
) -> None:
    theirs = await _other_member(session)
    assert (
        await client.patch(f"{API}/household/members/{theirs}", json={"name": "x"})
    ).status_code == 404
    assert (await client.delete(f"{API}/household/members/{theirs}")).status_code == 404
    assert (
        await client.get(f"{API}/planner/profile", params={"member_id": theirs})
    ).status_code == 404
    assert (await client.get(f"{API}/planner", params={"member_id": theirs})).status_code == 404
    resp = await client.post(
        f"{API}/planner/applications",
        json={"member_id": theirs, "card_slug": "plain-card", "applied_on": "2026-01-01"},
    )
    assert resp.status_code == 404
    card = await _add_card(client, date(2026, 1, 1))
    moved = await client.patch(f"{API}/wallet/cards/{card}", json={"member_id": theirs})
    assert moved.status_code == 422


async def test_profile_defaults_save_and_validation(client: httpx.AsyncClient) -> None:
    profile = (await client.get(f"{API}/planner/profile")).json()
    assert profile["saved"] is False
    assert (profile["pause_months"], profile["max_new_per_year"], profile["spacing_days"]) == (
        6,
        4,
        90,
    )
    assert profile["score_range"] == "unknown"

    body = {
        "score_range": "740-799",
        "loan_type": "mortgage",
        "loan_date": "2027-06-01",
        "pause_months": 3,
        "max_new_per_year": 2,
        "spacing_days": 120,
    }
    saved = (await client.put(f"{API}/planner/profile", json=body)).json()
    assert saved["saved"] is True
    assert saved["loan_date"] == "2027-06-01"
    assert saved["spacing_days"] == 120

    # Each member has their own profile.
    sam = (await client.post(f"{API}/household/members", json={"name": "Sam"})).json()
    theirs = (await client.get(f"{API}/planner/profile", params={"member_id": sam["id"]})).json()
    assert theirs["saved"] is False

    for bad in (
        {**body, "loan_date": None},
        {**body, "max_new_per_year": 25},
        {**body, "spacing_days": -1},
        {**body, "score_range": "750"},
    ):
        assert (await client.put(f"{API}/planner/profile", json=bad)).status_code == 422


async def test_applications_validation_and_listing(client: httpx.AsyncClient) -> None:
    ok = await client.post(
        f"{API}/planner/applications",
        json={
            "card_slug": "other-double",
            "applied_on": "2025-03-01",
            "bonus_received_on": "2025-05-01",
        },
    )
    assert ok.status_code == 201, ok.text
    assert ok.json()["card"]["slug"] == "other-double"
    assert ok.json()["issuer"] == "Other Bank"
    text_only = await client.post(
        f"{API}/planner/applications",
        json={"card_text": "Store card", "applied_on": "2026-02-01", "result": "denied"},
    )
    assert text_only.status_code == 201
    assert text_only.json()["card"] is None

    future = (TODAY + timedelta(days=5)).isoformat()
    for bad in (
        {"card_slug": "plain-card", "applied_on": future},
        {"card_slug": "plain-card", "applied_on": "2026-01-01", "bonus_received_on": "2025-12-01"},
        {
            "card_text": "x",
            "applied_on": "2026-01-01",
            "result": "denied",
            "bonus_received_on": "2026-02-01",
        },
        {"applied_on": "2026-01-01"},
        {"card_slug": "no-such-card", "applied_on": "2026-01-01"},
    ):
        assert (await client.post(f"{API}/planner/applications", json=bad)).status_code == 422

    listed = (await client.get(f"{API}/planner/applications")).json()["applications"]
    assert [a["applied_on"] for a in listed] == ["2026-02-01", "2025-03-01"]
    gone = await client.delete(f"{API}/planner/applications/{listed[0]['id']}")
    assert gone.status_code == 204
    assert (await client.delete(f"{API}/planner/applications/{listed[0]['id']}")).status_code == 404


async def test_plan_blocks_one_member_and_allows_the_other(
    client: httpx.AsyncClient, session: AsyncSession
) -> None:
    primary = (await _members(client))[0]["id"]
    sam = (await client.post(f"{API}/household/members", json={"name": "Sam"})).json()["id"]
    # Me: 5 new cards in the last 24 months (the oldest 20 months ago). Sam: one.
    first = TODAY - timedelta(days=600)
    my_cards = [await _add_card(client, first + timedelta(days=30 * i)) for i in range(5)]
    await _add_card(client, TODAY - timedelta(days=400), sam)
    # Spending: $1,000 a month on my first card, for the last 3 months.
    user_id = (await session.execute(select(User.id))).scalars().first()
    dining = await _dining(session)
    for i in range(3):
        session.add(
            Transaction(
                user_id=user_id,
                member_id=primary,
                user_card_id=my_cards[0],
                occurred_on=TODAY - timedelta(days=30 * i + 1),
                amount_cents=100000,
                merchant_text="Cafe",
                category_id=dining,
                category_source=CategorySource.USER,
                source=TransactionSource.MANUAL,
            )
        )
    await session.commit()

    mine = await client.get(f"{API}/planner", params={"months": 12})
    assert mine.status_code == 200, mine.text
    plan = mine.json()
    assert plan["member"]["id"] == primary
    assert plan["new_cards_24"] == 5
    # The first purchase was 61 days ago (62 counting today): under 90, so the plan values
    # blend in typical spending.
    assert plan["spending_basis"]["source"] == "blended"
    assert plan["spending_basis"]["logged_days"] == 62
    assert "Not financial advice" in plan["disclaimers"][0]
    double = next(c for c in plan["candidates"] if c["card"]["slug"] == "other-double")
    assert double["status"] == "blocked"
    assert double["blocks"][0]["rule_slug"] == "other-5-24"
    assert any("Other Bank 5/24" in line for line in double["why_not_now"])
    # plain-card is held open by me: not a candidate.
    assert all(c["card"]["slug"] != "plain-card" for c in plan["candidates"])
    assert len(plan["months"]) == 12
    if plan["months"][0]["pick"] is not None:
        assert plan["months"][0]["pick"]["card"]["slug"] != "other-double"

    theirs = (await client.get(f"{API}/planner", params={"member_id": sam, "months": 24})).json()
    assert len(theirs["months"]) == 24
    assert theirs["new_cards_24"] == 1
    pick = theirs["months"][0]["pick"]
    assert pick is not None
    assert pick["card"]["slug"] in {"other-double", "plain-card"}
    double = next(c for c in theirs["candidates"] if c["card"]["slug"] == "other-double")
    assert double["status"] == "allowed"
    assert (await client.get(f"{API}/planner", params={"months": 6})).status_code == 422
