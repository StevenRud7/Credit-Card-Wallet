"""Reminders on Postgres: GET /reminders, notification preferences, the four daily jobs
(idempotent, preference-aware, per user) and reminders in the notices inbox."""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator, Callable
from datetime import date, timedelta
from decimal import Decimal

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.db.user_scope_guard import SKIP_USER_SCOPE_CHECK
from app.domain.periods import add_months, quarter_of
from app.domain.reminders import ReminderKind
from app.models import (
    Card,
    CardCredit,
    CardFee,
    EarnRule,
    Notification,
    RotatingCalendar,
    SignupBonus,
    UserCard,
)
from app.models.enums import (
    BaseOrBonus,
    CreditFrequency,
    DataStatus,
    EarnMatchType,
    ResetBasis,
)
from app.services.dev_seed import DEV_TIMEZONE, seed_dev_user
from app.services.recurring import user_today
from app.services.reminders import ReminderService, create_due_notices
from app.workers import jobs
from tests.db.conftest import Catalog, make_catalog, make_user

LONG_AGO = date(2000, 1, 1)
TODAY = user_today(DEV_TIMEZONE)
FEE_DUE = TODAY + timedelta(days=40)  # its 30-day step is 10 days from now
BONUS_OPENED = TODAY - timedelta(days=80)  # 90-day window: deadline in 9 days
ROTATING_DEADLINE = TODAY + timedelta(days=20)
ALL = [k.value for k in ReminderKind]
# The test checks rows across users (an audited opt-out of the user-scope guard).
ALL_USERS = {SKIP_USER_SCOPE_CHECK: True}


async def _card(session: AsyncSession, cat: Catalog, slug: str, fee: int) -> Card:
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
    session.add_all(
        [
            CardFee(card_id=card.id, annual_fee_cents=fee, valid_from=LONG_AGO),
            EarnRule(
                card_id=card.id,
                base_or_bonus=BaseOrBonus.BASE,
                multiplier=Decimal(1),
                match_type=EarnMatchType.BASE,
                valid_from=LONG_AGO,
            ),
        ]
    )
    return card


@pytest.fixture
async def setup(session: AsyncSession) -> Catalog:
    cat = await make_catalog(session)
    premium = await _card(session, cat, "premium-card", 9500)
    bonus = await _card(session, cat, "bonus-card", 0)
    rotating = await _card(session, cat, "rotating-card", 0)
    session.add_all(
        [
            CardCredit(
                card_id=premium.id,
                key="dining",
                name="Dining credit",
                amount_cents=1000,
                frequency=CreditFrequency.MONTHLY,
                reset_basis=ResetBasis.CALENDAR,
                valid_from=LONG_AGO,
            ),
            SignupBonus(
                card_id=bonus.id,
                reward_points=60000,
                program_id=cat.program.id,
                min_spend_cents=400000,
                window_days=90,
                valid_from=LONG_AGO,
            ),
            EarnRule(
                card_id=rotating.id,
                base_or_bonus=BaseOrBonus.BONUS,
                multiplier=Decimal(5),
                match_type=EarnMatchType.ROTATING,
                requires_activation=True,
                valid_from=LONG_AGO,
            ),
            RotatingCalendar(
                card_id=rotating.id,
                year=TODAY.year,
                quarter=quarter_of(TODAY),
                category_ids=[cat.category.id],
                merchant_ids=[],
                activation_start=TODAY - timedelta(days=10),
                activation_deadline=ROTATING_DEADLINE,
            ),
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


async def wallet(client: httpx.AsyncClient, slug: str, opened: date) -> str:
    resp = await client.post(
        "/api/v1/wallet/cards", json={"card_slug": slug, "opened_on": opened.isoformat()}
    )
    assert resp.status_code == 201, resp.text
    card_id: str = resp.json()["id"]
    return card_id


async def full_wallet(client: httpx.AsyncClient) -> dict[str, str]:
    return {
        "premium": await wallet(client, "premium-card", add_months(FEE_DUE, -12)),
        "bonus": await wallet(client, "bonus-card", BONUS_OPENED),
        "rotating": await wallet(client, "rotating-card", LONG_AGO),
    }


async def test_preferences_default_on_and_partial_update(client: httpx.AsyncClient) -> None:
    resp = await client.get("/api/v1/me/notification-preferences")
    assert resp.status_code == 200, resp.text
    assert resp.json() == dict.fromkeys(ALL, True)
    resp = await client.put("/api/v1/me/notification-preferences", json={"credit_reset": False})
    assert resp.status_code == 200, resp.text
    assert resp.json() == {**dict.fromkeys(ALL, True), "credit_reset": False}
    # Only the kinds sent change.
    resp = await client.put(
        "/api/v1/me/notification-preferences", json={"annual_fee_upcoming": False}
    )
    expected = {**dict.fromkeys(ALL, True), "credit_reset": False, "annual_fee_upcoming": False}
    assert resp.json() == expected
    assert (await client.get("/api/v1/me/notification-preferences")).json() == expected
    bad = await client.put("/api/v1/me/notification-preferences", json={"credit_reset": "x"})
    assert bad.status_code == 422
    assert bad.headers["content-type"].startswith("application/problem+json")


async def test_upcoming_reminders_for_every_kind(client: httpx.AsyncClient) -> None:
    ids = await full_wallet(client)
    resp = await client.get("/api/v1/reminders", params={"days": 45})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["as_of"] == TODAY.isoformat()
    assert body["days"] == 45
    found = body["reminders"]
    assert {r["kind"] for r in found} == set(ALL)
    assert [r["notify_on"] for r in found] == sorted(r["notify_on"] for r in found)
    assert all(TODAY.isoformat() <= r["notify_on"] for r in found)

    fee = [r for r in found if r["kind"] == "annual_fee_upcoming"]
    assert [(r["notify_on"], r["due_on"]) for r in fee] == [
        ((FEE_DUE - timedelta(days=30)).isoformat(), FEE_DUE.isoformat())
    ]
    assert fee[0]["card"] == {
        "user_card_id": ids["premium"],
        "slug": "premium-card",
        "name": "Premium Card",
    }
    assert fee[0]["href"] == f"/wallet/{ids['premium']}?tab=fee-check"

    deadline = BONUS_OPENED + timedelta(days=89)
    bonus = [r for r in found if r["kind"] == "signup_bonus_deadline"]
    assert [r["notify_on"] for r in bonus] == [
        (deadline - timedelta(days=n)).isoformat() for n in (7, 3, 1)
    ]
    rotating = [r for r in found if r["kind"] == "rotating_activation"]
    assert [r["notify_on"] for r in rotating] == [
        (ROTATING_DEADLINE - timedelta(days=7)).isoformat()
    ]

    # Preferences filter the list.
    await client.put("/api/v1/me/notification-preferences", json={"credit_reset": False})
    found = (await client.get("/api/v1/reminders", params={"days": 45})).json()["reminders"]
    assert "credit_reset" not in {r["kind"] for r in found}

    # Activating the quarter removes its reminder.
    year, quarter = TODAY.year, quarter_of(TODAY)
    path = f"/api/v1/wallet/cards/{ids['rotating']}/activations/{year}/{quarter}"
    assert (await client.put(path)).status_code == 200
    found = (await client.get("/api/v1/reminders", params={"days": 45})).json()["reminders"]
    assert "rotating_activation" not in {r["kind"] for r in found}


async def test_days_is_validated(client: httpx.AsyncClient) -> None:
    for days in (0, 91, "x"):
        resp = await client.get("/api/v1/reminders", params={"days": days})
        assert resp.status_code == 422
        assert resp.headers["content-type"].startswith("application/problem+json")
    assert (await client.get("/api/v1/reminders")).json()["days"] == 30


async def test_reminders_need_a_user(app_factory: Callable[..., FastAPI]) -> None:
    app = app_factory(auth_mode="accounts")
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as c:
        for path in ("/api/v1/reminders", "/api/v1/me/notification-preferences"):
            assert (await c.get(path)).status_code == 401


async def _count(session: AsyncSession) -> int:
    count = await session.scalar(
        select(func.count()).select_from(Notification), execution_options=ALL_USERS
    )
    return int(count or 0)


async def test_jobs_create_notices_once_and_show_in_the_inbox(
    client: httpx.AsyncClient,
    session: AsyncSession,
    sessionmaker: async_sessionmaker[AsyncSession],
    caplog: pytest.LogCaptureFixture,
) -> None:
    ids = await full_wallet(client)
    ctx = {"sessionmaker": sessionmaker}
    job_fns = [
        jobs.signup_bonus_deadline_reminders,
        jobs.credit_reset_reminders,
        jobs.annual_fee_upcoming,
        jobs.rotating_activation_reminders,
    ]
    with caplog.at_level(logging.INFO, logger="app.services.reminders"):
        first = [await fn(ctx) for fn in job_fns]
    # Today: the bonus's 14-day step (deadline in 9 days), the fee is 40 days out (its step
    # is in 10 days: nothing yet), and the rotating quarter was announced 10 days ago.
    created = {fn.__name__: r["created"] for fn, r in zip(job_fns, first, strict=True)}
    assert created["signup_bonus_deadline_reminders"] == 1
    assert created["annual_fee_upcoming"] == 0
    assert created["rotating_activation_reminders"] == 1
    assert created["credit_reset_reminders"] in (0, 1)  # 1 only in a month's last 7 days
    total = await _count(session)
    assert total == sum(created.values())
    # Logs carry counts, never ids, names or card details.
    messages = " ".join(r.getMessage() for r in caplog.records)
    assert "created" in messages
    for secret in (*ids.values(), "Bonus Card", "Rotating Card", "premium"):
        assert secret not in messages

    # Running again creates nothing.
    again = [await fn(ctx) for fn in job_fns]
    assert all(r["created"] == 0 for r in again)
    assert await _count(session) == total

    resp = await client.get("/api/v1/me/notices")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    reminders = [n for n in body["notices"] if n["kind"] != "card_data_change"]
    assert len(reminders) == total
    assert body["unread_count"] == total
    bonus = next(n for n in reminders if n["kind"] == "signup_bonus_deadline")
    assert bonus["title"] == "Sign-up bonus: 9 days left"
    assert bonus["href"] == f"/wallet/{ids['bonus']}?tab=bonus"
    assert bonus["due_on"] == (BONUS_OPENED + timedelta(days=89)).isoformat()
    assert bonus["card"] == {"slug": "bonus-card", "name": "Bonus Card"}
    assert "Bonus Card" in bonus["summary"]

    read = await client.post(f"/api/v1/me/notices/{bonus['id']}/read")
    assert read.status_code == 200, read.text
    assert read.json()["unread_count"] == total - 1
    assert (await client.post("/api/v1/me/notices/read-all")).json()["unread_count"] == 0


async def test_jobs_respect_preferences_and_users(
    client: httpx.AsyncClient, session: AsyncSession, setup: Catalog
) -> None:
    await full_wallet(client)
    await client.put("/api/v1/me/notification-preferences", json={"signup_bonus_deadline": False})
    # Another user holding the bonus card gets their own notice; the dev user (off) none.
    other, member = await make_user(session, "Other")
    bonus_card = (await session.execute(select(Card).where(Card.slug == "bonus-card"))).scalar_one()
    session.add(
        UserCard(user_id=other, member_id=member, card_id=bonus_card.id, opened_on=BONUS_OPENED)
    )
    await session.commit()
    result = await create_due_notices(session, ReminderKind.SIGNUP_BONUS_DEADLINE)
    assert result == {"users": 1, "created": 1, "failed": 0}
    rows = (
        await session.execute(
            select(Notification.user_id, Notification.kind), execution_options=ALL_USERS
        )
    ).all()
    assert rows == [(other, "signup_bonus_deadline")]
    # The other user's notice isn't in the dev user's inbox.
    body = (await client.get("/api/v1/me/notices")).json()
    assert [n for n in body["notices"] if n["kind"] == "signup_bonus_deadline"] == []
    # And each user's reminders are their own.
    theirs = await ReminderService(session, other).upcoming(45)
    assert {r.card.slug for r in theirs.reminders} == {"bonus-card"}
