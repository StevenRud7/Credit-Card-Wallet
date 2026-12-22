"""Per-card trackers on Postgres: fee check, credits (and unused credits in the rewards
summary), sign-up bonus. Auth, isolation and validation per endpoint."""

from __future__ import annotations

from collections.abc import AsyncIterator, Callable
from datetime import date, timedelta
from decimal import Decimal

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.domain.periods import add_months
from app.models import (
    Card,
    CardCredit,
    CardFee,
    EarnRule,
    ProductChangePath,
    SignupBonus,
    User,
    UserCard,
)
from app.models.enums import (
    BaseOrBonus,
    CreditFrequency,
    DataStatus,
    EarnMatchType,
    ProductChangeKind,
    ResetBasis,
)
from app.services.dev_seed import DEV_TIMEZONE, seed_dev_user
from app.services.recurring import user_today
from app.services.rewards import score_user
from tests.db.conftest import Catalog, make_catalog, make_user

LONG_AGO = date(2000, 1, 1)
TODAY = user_today(DEV_TIMEZONE)


async def _card(session: AsyncSession, cat: Catalog, slug: str, fee: int, mult: str) -> Card:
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
                multiplier=Decimal(mult),
                match_type=EarnMatchType.BASE,
                valid_from=LONG_AGO,
            ),
        ]
    )
    return card


@pytest.fixture
async def setup(session: AsyncSession) -> Catalog:
    cat = await make_catalog(session)
    premium = await _card(session, cat, "premium-card", 9500, "2")
    plain = await _card(session, cat, "plain-card", 0, "1")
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
                card_id=premium.id,
                reward_points=60000,
                program_id=cat.program.id,
                min_spend_cents=400000,
                window_days=90,
                valid_from=LONG_AGO,
            ),
            ProductChangePath(
                from_card_id=premium.id,
                to_card_id=plain.id,
                kind=ProductChangeKind.DOWNGRADE,
                notes="Call to switch.",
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


async def spend(client: httpx.AsyncClient, card_id: str, on: date, cents: int) -> None:
    resp = await client.post(
        "/api/v1/transactions",
        json={
            "occurred_on": on.isoformat(),
            "amount_cents": cents,
            "merchant_text": "Corner shop",
            "category_slug": "dining",
            "user_card_id": card_id,
        },
    )
    assert resp.status_code == 201, resp.text


# ---- fee check ----


async def test_fee_check_windows_next_fee_and_downgrade(client: httpx.AsyncClient) -> None:
    opened = TODAY - timedelta(days=200)
    premium = await wallet(client, "premium-card", opened)
    await spend(client, premium, TODAY - timedelta(days=5), 100000)
    resp = await client.get(f"/api/v1/cards/{premium}/fee-check")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["card"]["id"] == premium
    assert body["next_fee_cents"] == 9500
    assert body["next_fee_date"] == add_months(opened, 12).isoformat()
    trailing = body["trailing_12_months"]
    # $1,000 at 2x x 1.25 cents = $25.00, all beyond next-best (the only card).
    assert trailing["rewards_cents"] == 2500
    assert trailing["marginal_rewards_cents"] == 2500
    assert trailing["fee_cents"] == 9500
    assert trailing["net_cents"] == 2500 - 9500
    assert body["earns_its_fee"] is False
    assert body["cardmember_year"]["start"] == opened.isoformat()
    [down] = body["downgrades"]
    assert (down["slug"], down["fee_cents"], down["notes"]) == ("plain-card", 0, "Call to switch.")
    # Plain earns 1x = $12.50 with no fee: $12.50 - (-$70.00) = $82.50 better.
    assert down["gain_cents"] == 1250 + 7000
    assert any("Consider switching to Plain Card" in r for r in body["reasons"])


async def test_fee_check_closed_unknown_and_other_users_cards(
    client: httpx.AsyncClient, session: AsyncSession, setup: Catalog
) -> None:
    premium = await wallet(client, "premium-card", TODAY - timedelta(days=400))
    closed = await client.patch(
        f"/api/v1/wallet/cards/{premium}",
        json={"closed_on": (TODAY - timedelta(days=3)).isoformat(), "status": "closed"},
    )
    assert closed.status_code == 200, closed.text
    assert (await client.get(f"/api/v1/cards/{premium}/fee-check")).status_code == 409

    other_user, other_member = await make_user(session, "Other")
    theirs = UserCard(
        user_id=other_user, member_id=other_member, card_id=setup.card.id, opened_on=LONG_AGO
    )
    session.add(theirs)
    await session.commit()
    for path in ("fee-check", "credits", "signup-bonus"):
        resp = await client.get(f"/api/v1/cards/{theirs.id}/{path}")
        assert resp.status_code == 404, (path, resp.text)
    resp = await client.put(
        f"/api/v1/cards/{theirs.id}/credits/dining/usage", json={"used_cents": 1}
    )
    assert resp.status_code == 404
    assert (await client.get("/api/v1/cards/not-a-uuid/fee-check")).status_code == 422


async def test_trackers_need_a_session(app_factory: Callable[..., FastAPI]) -> None:
    app = app_factory(auth_mode="accounts")
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as c:
        card = "00000000-0000-0000-0000-000000000001"
        for path in (
            f"/api/v1/cards/{card}/fee-check",
            f"/api/v1/cards/{card}/credits",
            f"/api/v1/cards/{card}/signup-bonus",
            "/api/v1/credits",
        ):
            assert (await c.get(path)).status_code == 401, path


# ---- credits ----


async def test_credits_usage_history_and_validation(client: httpx.AsyncClient) -> None:
    premium = await wallet(client, "premium-card", TODAY - timedelta(days=200))
    body = (await client.get(f"/api/v1/cards/{premium}/credits")).json()
    [credit] = body["credits"]
    month = TODAY.replace(day=1)
    assert (credit["key"], credit["amount_cents"], credit["used_cents"]) == ("dining", 1000, 0)
    assert credit["period_start"] == month.isoformat()
    assert credit["next_reset"] == add_months(month, 1).isoformat()
    assert credit["history"][0]["period_start"] == add_months(month, -1).isoformat()
    assert credit["history"][0]["left_cents"] == 1000

    usage = f"/api/v1/cards/{premium}/credits/dining/usage"
    resp = await client.put(usage, json={"used_cents": 400})
    assert resp.status_code == 200, resp.text
    assert resp.json()["credits"][0]["left_cents"] == 600
    # Adjusting overwrites the period's total.
    resp = await client.put(usage, json={"used_cents": 700})
    assert resp.json()["credits"][0]["used_cents"] == 700

    last_month = add_months(month, -1).isoformat()
    resp = await client.put(usage, json={"used_cents": 1000, "period_start": last_month})
    assert resp.json()["credits"][0]["history"][0]["used_cents"] == 1000

    bad = [
        ({"used_cents": 1001}, 422),  # more than the credit
        ({"used_cents": -1}, 422),
        ({"used_cents": 10, "period_start": (month + timedelta(days=3)).isoformat()}, 422),
        ({"used_cents": 10, "period_start": add_months(month, 1).isoformat()}, 422),
        ({"used_cents": 10, "period_start": "2001-01-01"}, 422),  # before opening
    ]
    for payload, code in bad:
        assert (await client.put(usage, json=payload)).status_code == code, payload
    missing = await client.put(
        f"/api/v1/cards/{premium}/credits/no-such-credit/usage", json={"used_cents": 1}
    )
    assert missing.status_code == 404


async def test_credits_overview_and_unused_in_rewards_summary(client: httpx.AsyncClient) -> None:
    premium = await wallet(client, "premium-card", TODAY - timedelta(days=200))
    await wallet(client, "plain-card", TODAY - timedelta(days=200))  # no credits
    overview = (await client.get("/api/v1/credits")).json()
    [item] = overview["items"]
    assert item["card"]["id"] == premium
    assert item["left_cents"] == 1000
    days = (add_months(TODAY.replace(day=1), 1) - TODAY).days
    assert item["days_until_reset"] == days
    assert item["resets_soon"] is (days <= 14)

    # Two finished months; $4 used in the later one -> $10 + $6 unused.
    month = TODAY.replace(day=1)
    p1, p2 = add_months(month, -1), add_months(month, -2)
    await client.put(
        f"/api/v1/cards/{premium}/credits/dining/usage",
        json={"used_cents": 400, "period_start": p1.isoformat()},
    )
    summary = await client.get(
        "/api/v1/rewards/summary",
        params={"from": p2.isoformat(), "to": (month - timedelta(days=1)).isoformat()},
    )
    assert summary.status_code == 200, summary.text
    body = summary.json()
    assert body["unused_credits_cents"] == 1000 + 600
    # Earned/optimal/missed are unchanged by credits.
    assert body["totals"]["missed_cents"] == 0
    # The current (unfinished) month never counts.
    now = await client.get(
        "/api/v1/rewards/summary", params={"from": month.isoformat(), "to": TODAY.isoformat()}
    )
    assert now.json()["unused_credits_cents"] == 0


# ---- sign-up bonus ----


async def test_signup_bonus_catalog_offer_then_targeted_offer(client: httpx.AsyncClient) -> None:
    opened = TODAY - timedelta(days=10)
    premium = await wallet(client, "premium-card", opened)
    await spend(client, premium, TODAY - timedelta(days=2), 150000)
    path = f"/api/v1/cards/{premium}/signup-bonus"

    body = (await client.get(path)).json()
    assert body["tracked"] is False
    offer = body["offer"]
    assert (offer["source"], offer["min_spend_cents"], offer["reward_points"]) == (
        "catalog",
        400000,
        60000,
    )
    assert offer["deadline_on"] == (opened + timedelta(days=89)).isoformat()
    progress = body["progress"]
    assert progress["progress_cents"] == 150000
    assert progress["remaining_cents"] == 250000
    assert progress["status"] in {"on_track", "at_risk"}
    # 60,000 points at 1.25 cents.
    assert progress["value_cents"] == 75000

    # A targeted offer: $1,000 minimum for 80,000 points -> already met.
    saved = await client.put(path, json={"min_spend_cents": 100000, "reward_points": 80000})
    assert saved.status_code == 200, saved.text
    body = saved.json()
    assert body["tracked"] is True
    assert body["offer"]["source"] == "yours"
    assert body["catalog_offer"]["min_spend_cents"] == 400000
    assert body["progress"]["status"] == "met"
    assert body["progress"]["value_cents"] == 100000

    received = await client.put(
        path,
        json={
            "min_spend_cents": 100000,
            "reward_points": 80000,
            "received_on": TODAY.isoformat(),
        },
    )
    assert received.json()["received_on"] == TODAY.isoformat()

    for payload in (
        {"reward_points": 1, "reward_cents": 1},
        {"started_on": (opened - timedelta(days=1)).isoformat()},
        {"deadline_on": (opened - timedelta(days=1)).isoformat()},
        {"deadline_on": (opened + timedelta(days=800)).isoformat()},
        {"received_on": (TODAY + timedelta(days=1)).isoformat()},
        {"min_spend_cents": -5},
        {"bogus": 1},
    ):
        assert (await client.put(path, json=payload)).status_code == 422, payload

    assert (await client.delete(path)).status_code == 204
    assert (await client.get(path)).json()["tracked"] is False
    assert (await client.delete(path)).status_code == 404


async def test_signup_bonus_on_a_card_without_an_offer(client: httpx.AsyncClient) -> None:
    plain = await wallet(client, "plain-card", TODAY - timedelta(days=5))
    path = f"/api/v1/cards/{plain}/signup-bonus"
    body = (await client.get(path)).json()
    assert body["offer"] is None
    assert body["progress"] is None
    assert (await client.put(path, json={})).status_code == 422
    assert (await client.put(path, json={"min_spend_cents": 50000})).status_code == 422
    deadline = (TODAY + timedelta(days=60)).isoformat()
    saved = await client.put(
        path, json={"min_spend_cents": 50000, "reward_cents": 20000, "deadline_on": deadline}
    )
    assert saved.status_code == 200, saved.text
    body = saved.json()
    assert body["offer"]["reward_cents"] == 20000
    assert body["progress"]["value_cents"] == 20000
    assert body["progress"]["remaining_cents"] == 50000


async def test_rewards_match_and_apple_pay_switch(
    client: httpx.AsyncClient, session: AsyncSession, setup: Catalog
) -> None:
    # A match-only offer (Discover it Chrome style) and Apple Pay-only rates.
    match_card = await _card(session, setup, "match-card", 0, "1")
    apple = await _card(session, setup, "apple-card", 0, "1")
    session.add_all(
        [
            SignupBonus(
                card_id=match_card.id,
                min_spend_cents=0,
                window_days=365,
                match_multiplier=Decimal(1),
                match_days=365,
                valid_from=LONG_AGO,
            ),
            EarnRule(
                card_id=apple.id,
                base_or_bonus=BaseOrBonus.BASE,
                multiplier=Decimal(2),
                match_type=EarnMatchType.BASE,
                apple_pay_only=True,
                valid_from=LONG_AGO,
            ),
        ]
    )
    await session.commit()

    opened = TODAY - timedelta(days=10)
    matched = await wallet(client, "match-card", opened)
    await spend(client, matched, TODAY - timedelta(days=1), 10000)
    body = (await client.get(f"/api/v1/cards/{matched}/signup-bonus")).json()
    assert (body["offer"]["match_multiplier"], body["offer"]["match_days"]) == ("1", 365)
    progress = body["progress"]
    assert progress["status"] == "met"
    assert progress["match_ends_on"] == (opened + timedelta(days=364)).isoformat()
    # $100 at 1x = 100 points at 1.25 cents = 125 cents earned, matched 1:1.
    assert (progress["match_earned_cents"], progress["match_cents"]) == (125, 125)
    assert progress["value_cents"] == 125
    catalog = (await client.get("/api/v1/catalog/cards/match-card")).json()
    assert catalog["card"]["signup_bonus"]["match_multiplier"] == "1"

    card_id = await wallet(client, "apple-card", opened)
    cards = {c["id"]: c for c in (await client.get("/api/v1/wallet/cards")).json()["cards"]}
    assert (cards[card_id]["apple_pay_rules"], cards[card_id]["pays_with_apple_pay"]) == (
        True,
        True,
    )
    assert cards[matched]["apple_pay_rules"] is False
    await spend(client, card_id, TODAY, 10000)
    earned = await _earned_on(session, card_id)
    assert earned == Decimal(250)  # 2x with Apple Pay: 200 points at 1.25 cents

    off = await client.patch(f"/api/v1/wallet/cards/{card_id}", json={"pays_with_apple_pay": False})
    assert off.status_code == 200, off.text
    assert off.json()["pays_with_apple_pay"] is False
    assert await _earned_on(session, card_id) == Decimal(125)  # back to 1x


async def _earned_on(session: AsyncSession, user_card_id: str) -> Decimal:
    user_id = (
        await session.execute(select(User.id).where(User.is_dev_local_user.is_(True)))
    ).scalar_one()
    scored = await score_user(session, user_id, TODAY)
    return sum(
        (t.earned_cents for t in scored.report.transactions if t.user_card_id == user_card_id),
        Decimal(0),
    )
