"""End to end for a two-member household (Phase 2 wrap-up): add a member, give them a
card, then pooling, fit, what-if and the planner all work per member.

Me holds a cash-back card whose points pool into Test Points when a "premium" card is
held, and the rule allows household pooling (like Chase Freedom -> a partner's Sapphire).
Sam, the second member, holds the premium card.
"""

from __future__ import annotations

from collections.abc import AsyncIterator, Callable
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models import Card, CardFee, EarnRule, PointPoolingRule, RewardProgram
from app.models.enums import BaseOrBonus, DataStatus, EarnMatchType, ProgramKind
from app.services.dev_seed import seed_dev_user
from tests.db.conftest import Catalog, make_catalog

LONG_AGO = date(2000, 1, 1)
TODAY = datetime.now(UTC).date()


async def _card(
    session: AsyncSession, cat: Catalog, slug: str, *, program_id: object, fee: int, mult: str
) -> Card:
    card = Card(
        slug=slug,
        name=slug.replace("-", " ").title(),
        issuer_id=cat.card.issuer_id,
        network_id=cat.card.network_id,
        program_id=program_id,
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
async def client(
    app_factory: Callable[..., FastAPI],
    session: AsyncSession,
    sessionmaker: async_sessionmaker[AsyncSession],
) -> AsyncIterator[httpx.AsyncClient]:
    cat = await make_catalog(session)
    cash = RewardProgram(
        slug="test-cash", name="Test Cash", kind=ProgramKind.CASH, default_cpp=Decimal(1)
    )
    session.add(cash)
    await session.flush()
    cashback = await _card(session, cat, "cashback-card", program_id=cash.id, fee=0, mult="1.5")
    premium = await _card(
        session, cat, "premium-card", program_id=cat.program.id, fee=9500, mult="1"
    )
    await _card(session, cat, "spare-card", program_id=cash.id, fee=0, mult="2")
    await session.flush()
    session.add(
        PointPoolingRule(
            card_id=cashback.id,
            pools_into_program_id=cat.program.id,
            requires_any_card_ids=[premium.id],
            household=True,
        )
    )
    await session.commit()
    await seed_dev_user(session)
    app = app_factory(auth_mode="dev_local")
    app.state.sessionmaker = sessionmaker
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as c:
        yield c


async def test_two_member_household_end_to_end(client: httpx.AsyncClient) -> None:
    # 1. A second member, holding the premium card; Me holds the cash-back card.
    sam = await client.post("/api/v1/household/members", json={"name": "Sam"})
    assert sam.status_code == 201, sam.text
    sam_id = sam.json()["id"]
    members = (await client.get("/api/v1/household/members")).json()["members"]
    me_id = next(m["id"] for m in members if m["is_primary"])

    opened = (TODAY - timedelta(days=400)).isoformat()
    mine = await client.post(
        "/api/v1/wallet/cards", json={"card_slug": "cashback-card", "opened_on": opened}
    )
    theirs = await client.post(
        "/api/v1/wallet/cards", json={"card_slug": "premium-card", "opened_on": opened}
    )
    assert mine.status_code == theirs.status_code == 201
    moved = await client.patch(
        f"/api/v1/wallet/cards/{theirs.json()['id']}", json={"member_id": sam_id}
    )
    assert moved.status_code == 200, moved.text
    assert moved.json()["member"]["id"] == sam_id

    # Some spending for Me on the cash-back card.
    for days in (30, 60, 90):
        resp = await client.post(
            "/api/v1/transactions",
            json={
                "occurred_on": (TODAY - timedelta(days=days)).isoformat(),
                "amount_cents": 50000,
                "merchant_text": "Shop",
                "category_slug": "dining",
                "user_card_id": mine.json()["id"],
            },
        )
        assert resp.status_code == 201, resp.text

    # 2. Pooling: Me's cash-back points pool through Sam's card (household rule).
    eco = (
        await client.get("/api/v1/recommendations/ecosystem", params={"member_id": me_id})
    ).json()
    link = eco["links"][0]
    assert link["household"] is True
    assert [v["member"] for v in link["via"]] == ["Sam"]
    sam_eco = await client.get("/api/v1/recommendations/ecosystem", params={"member_id": sam_id})
    assert sam_eco.status_code == 200

    # 3. Fit and what-if per member.
    fit = await client.post(
        "/api/v1/recommendations/fit", json={"card_slugs": ["spare-card"], "member_id": me_id}
    )
    assert fit.status_code == 200, fit.text
    assert fit.json()["member"]["name"] == "Me"
    # Sam's card can't be removed from Me's what-if.
    wrong = await client.post(
        "/api/v1/recommendations/what-if",
        json={"remove_user_card_ids": [theirs.json()["id"]], "member_id": me_id},
    )
    assert wrong.status_code == 422
    sams = await client.post(
        "/api/v1/recommendations/what-if",
        json={"remove_user_card_ids": [theirs.json()["id"]], "member_id": sam_id},
    )
    assert sams.status_code == 200, sams.text

    # 4. The planner plans each member separately, with their own card counts.
    for member_id, name in ((me_id, "Me"), (sam_id, "Sam")):
        plan = await client.get("/api/v1/planner", params={"member_id": member_id, "months": 12})
        assert plan.status_code == 200, plan.text
        body = plan.json()
        assert body["member"]["name"] == name
        assert body["new_cards_24"] == 1
        held = {c["card"]["slug"] for c in body["candidates"]}
        # A member's own open card is never a candidate for them.
        assert ("cashback-card" in held) is (name == "Sam")
        assert ("premium-card" in held) is (name == "Me")
