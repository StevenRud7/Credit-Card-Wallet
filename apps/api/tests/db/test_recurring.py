"""Recurring bills: API, the idempotent daily job, and better-card advice (Postgres)."""

from __future__ import annotations

from collections.abc import AsyncIterator, Callable
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models import (
    Card,
    CardFee,
    Category,
    EarnRule,
    Merchant,
    MerchantCardCoding,
    Transaction,
    User,
)
from app.models.enums import (
    BaseOrBonus,
    CodingStatus,
    DataStatus,
    EarnMatchType,
    MerchantConfidence,
)
from app.services.dev_seed import DEV_TIMEZONE, seed_dev_user
from app.services.recurring import materialize_due, user_today
from tests.db.conftest import Catalog, make_catalog

# The dev user's own today: in UTC it's a day ahead of New York every evening.
TODAY = user_today(DEV_TIMEZONE)


async def _verified_card(
    session: AsyncSession,
    cat: Catalog,
    slug: str,
    rules: list[tuple[EarnMatchType, str, str | None]],
) -> Card:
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
    session.add(CardFee(card_id=card.id, annual_fee_cents=0, valid_from=date(2000, 1, 1)))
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
                valid_from=date(2000, 1, 1),
            )
        )
    return card


@pytest.fixture
async def setup(session: AsyncSession) -> Catalog:
    cat = await make_catalog(session)
    streaming = Category(slug="streaming", name="Streaming services")
    session.add(streaming)
    await session.flush()
    session.add(
        Merchant(
            slug="netflix",
            name="Netflix",
            default_category_id=streaming.id,
            confidence=MerchantConfidence.HIGH,
        )
    )
    # A plain 1x card and a 3x-streaming card.
    await _verified_card(session, cat, "plain-card", [(EarnMatchType.BASE, "1", None)])
    await _verified_card(
        session,
        cat,
        "streaming-card",
        [(EarnMatchType.BASE, "1", None), (EarnMatchType.CATEGORY, "3", str(streaming.id))],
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


async def wallet(client: httpx.AsyncClient, slug: str, opened: str = "2024-01-01") -> str:
    resp = await client.post("/api/v1/wallet/cards", json={"card_slug": slug, "opened_on": opened})
    assert resp.status_code == 201, resp.text
    card_id: str = resp.json()["id"]
    return card_id


async def tx_count(session: AsyncSession) -> int:
    user_id = (await session.execute(select(User.id))).scalar_one()
    return int(
        await session.scalar(
            select(func.count()).select_from(Transaction).where(Transaction.user_id == user_id)
        )
        or 0
    )


async def test_add_logs_past_and_today_charges_then_lists_with_advice(
    client: httpx.AsyncClient, session: AsyncSession
) -> None:
    plain = await wallet(client, "plain-card")
    streaming = await wallet(client, "streaming-card")
    first = (TODAY - timedelta(days=70)).replace(day=1)
    resp = await client.post(
        "/api/v1/recurring",
        json={
            "merchant_slug": "netflix",
            "amount_cents": 1799,
            "frequency": "monthly",
            "first_charge_on": first.isoformat(),
            "user_card_id": plain,
        },
    )
    assert resp.status_code == 201, resp.text
    bill = resp.json()
    assert bill["category"]["slug"] == "streaming"
    assert bill["next_charge_on"] > TODAY.isoformat()

    logged = (await client.get("/api/v1/transactions", params={"q": "netflix"})).json()
    months = len({t["occurred_on"][:7] for t in logged["transactions"]})
    assert logged["total_count"] == months >= 3  # one charge per month, past ones back-filled
    assert all(t["source"] == "recurring" for t in logged["transactions"])

    advice = bill["advice"]
    assert advice["better_card"]["id"] == streaming
    # Cents of value per dollar: 1x and 3x at the test program's 1.25 cents per point.
    assert advice["current_cents_per_dollar"] == "1.25"
    assert advice["better_cents_per_dollar"] == "3.75"
    # (3x - 1x) on $17.99, 12 times a year at the test program's 1.25 cpp.
    assert advice["yearly_gain_cents"] == round(Decimal("17.99") * 2 * Decimal("1.25") * 12)
    assert "base rate" in advice["reason"]
    assert "netflix" not in advice["reason"]  # names, not catalog slugs

    listed = (await client.get("/api/v1/recurring")).json()
    assert listed["monthly_total_cents"] == 1799

    # Moving it to the better card clears the flag.
    moved = await client.patch(f"/api/v1/recurring/{bill['id']}", json={"user_card_id": streaming})
    assert moved.json()["advice"] is None


async def test_job_is_idempotent_and_catches_up(
    client: httpx.AsyncClient, session: AsyncSession, sessionmaker: async_sessionmaker[AsyncSession]
) -> None:
    resp = await client.post(
        "/api/v1/recurring",
        json={
            "merchant_text": "Gym membership",
            "category_slug": "dining",
            "amount_cents": 5000,
            "frequency": "weekly",
            "first_charge_on": (TODAY + timedelta(days=1)).isoformat(),
        },
    )
    assert resp.status_code == 201
    assert await tx_count(session) == 0  # nothing due yet

    later = datetime.now(UTC) + timedelta(days=22)
    async with sessionmaker() as s:
        first_run = await materialize_due(s, later)
    async with sessionmaker() as s:
        second_run = await materialize_due(s, later)
    assert first_run["charges"] == 4  # tomorrow + 3 more weekly charges, caught up at once
    assert second_run["charges"] == 0  # running again never double-logs
    assert await tx_count(session) == 4


async def test_pause_resume_and_delete_keep_history(
    client: httpx.AsyncClient, session: AsyncSession, sessionmaker: async_sessionmaker[AsyncSession]
) -> None:
    resp = await client.post(
        "/api/v1/recurring",
        json={
            "merchant_slug": "netflix",
            "amount_cents": 999,
            "frequency": "monthly",
            "first_charge_on": TODAY.isoformat(),
        },
    )
    bill = resp.json()
    assert await tx_count(session) == 1  # today's charge
    assert bill["advice"] is None  # no cards in the wallet: nothing to suggest

    paused = await client.patch(f"/api/v1/recurring/{bill['id']}", json={"active": False})
    assert paused.json()["active"] is False
    async with sessionmaker() as s:
        assert (await materialize_due(s, datetime.now(UTC) + timedelta(days=95)))["charges"] == 0

    assert (await client.delete(f"/api/v1/recurring/{bill['id']}")).status_code == 204
    assert await tx_count(session) == 1  # logged charges stay
    assert (await client.get("/api/v1/recurring")).json()["bills"] == []
    assert (await client.delete(f"/api/v1/recurring/{bill['id']}")).status_code == 404


async def test_advice_uses_confirmed_merchant_codings(
    client: httpx.AsyncClient, session: AsyncSession, setup: Catalog
) -> None:
    plain = await wallet(client, "plain-card")
    streaming_card_id = await wallet(client, "streaming-card")
    # A merchant that usually codes as dining (neither card earns more there)...
    box = Merchant(
        slug="music-box",
        name="Music Box",
        default_category_id=setup.category.id,
        confidence=MerchantConfidence.MEDIUM,
    )
    session.add(box)
    await session.commit()
    resp = await client.post(
        "/api/v1/recurring",
        json={
            "merchant_slug": "music-box",
            "amount_cents": 1000,
            "frequency": "monthly",
            "first_charge_on": (TODAY + timedelta(days=3)).isoformat(),
            "user_card_id": plain,
        },
    )
    assert resp.status_code == 201, resp.text
    assert resp.json()["advice"] is None

    # ...but is confirmed to code as streaming on the streaming card (3x).
    streaming = (
        await session.execute(select(Category).where(Category.slug == "streaming"))
    ).scalar_one()
    card = (await session.execute(select(Card).where(Card.slug == "streaming-card"))).scalar_one()
    session.add(
        MerchantCardCoding(
            merchant_id=box.id,
            card_id=card.id,
            observed_category_id=streaming.id,
            report_count=3,
            status=CodingStatus.CONFIRMED,
        )
    )
    await session.commit()
    [bill] = (await client.get("/api/v1/recurring")).json()["bills"]
    advice = bill["advice"]
    assert advice["better_card"]["id"] == streaming_card_id
    assert advice["better_cents_per_dollar"] == "3.75"
    assert "Confirmed" not in advice["reason"]


async def test_closed_card_charges_log_as_unknown_card(
    client: httpx.AsyncClient, session: AsyncSession, sessionmaker: async_sessionmaker[AsyncSession]
) -> None:
    card = await wallet(client, "plain-card", opened="2024-01-01")
    start = TODAY - timedelta(days=60)
    await client.patch(
        f"/api/v1/wallet/cards/{card}",
        json={"status": "closed", "closed_on": (TODAY - timedelta(days=30)).isoformat()},
    )
    resp = await client.post(
        "/api/v1/recurring",
        json={
            "merchant_slug": "netflix",
            "amount_cents": 1500,
            "frequency": "weekly",
            "first_charge_on": start.isoformat(),
            "user_card_id": card,
        },
    )
    assert resp.status_code == 201
    txs = (await client.get("/api/v1/transactions", params={"limit": 50})).json()["transactions"]
    on_card = [t for t in txs if t["card"] is not None]
    unknown = [t for t in txs if t["card"] is None]
    assert on_card
    assert unknown
    assert all(t["occurred_on"] > (TODAY - timedelta(days=30)).isoformat() for t in unknown)


@pytest.mark.parametrize(
    ("body", "status", "message"),
    [
        ({"first_charge_on": (TODAY - timedelta(days=800)).isoformat()}, 422, "2 years"),
        ({"first_charge_on": (TODAY + timedelta(days=400)).isoformat()}, 422, "future"),
        ({"merchant_slug": None, "merchant_text": "Rent 123456789012"}, 422, "account numbers"),
        ({"frequency": "daily"}, 422, None),
    ],
)
async def test_validation(
    client: httpx.AsyncClient, body: dict[str, object], status: int, message: str | None
) -> None:
    payload = {
        "merchant_slug": "netflix",
        "amount_cents": 1000,
        "frequency": "monthly",
        "first_charge_on": TODAY.isoformat(),
    } | body
    resp = await client.post("/api/v1/recurring", json=payload)
    assert resp.status_code == status
    if message:
        assert message in resp.json()["detail"]
