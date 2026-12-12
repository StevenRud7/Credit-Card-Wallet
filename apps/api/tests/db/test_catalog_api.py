"""GET /api/v1/catalog/cards against the real schema (Postgres)."""

from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import httpx
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models import (
    CapGroup,
    Card,
    CardCredit,
    CardFee,
    EarnRule,
    RotatingCalendar,
    SignupBonus,
)
from app.models.enums import (
    BaseOrBonus,
    CapPeriod,
    CreditFrequency,
    DataStatus,
    EarnMatchType,
    ResetBasis,
)
from tests.db.conftest import make_catalog


async def test_lists_only_verified_cards_with_current_terms(
    app_factory: Callable[..., FastAPI],
    session: AsyncSession,
    sessionmaker: async_sessionmaker[AsyncSession],
) -> None:
    cat = await make_catalog(session)
    today = datetime.now(UTC).date()
    past, future = today - timedelta(days=400), today + timedelta(days=400)
    card = cat.card
    card.data_status = DataStatus.VERIFIED
    card.last_verified_on = today
    draft = Card(
        slug="draft-card",
        name="Draft Card",
        issuer_id=card.issuer_id,
        network_id=card.network_id,
        program_id=card.program_id,
        color="#123456",
    )
    cap = CapGroup(
        card_id=card.id,
        key="dining-cap",
        cap_amount_cents=5_000_000,
        period=CapPeriod.CALENDAR_YEAR,
        rate_after_cap=Decimal(1),
        valid_from=past,
    )
    session.add_all([draft, cap])
    await session.flush()
    session.add_all(
        [
            # Old fee closed yesterday-ish; only the current one is returned.
            CardFee(card_id=card.id, annual_fee_cents=25000, valid_from=past, valid_to=today),
            CardFee(card_id=card.id, annual_fee_cents=32500, fx_fee_bps=0, valid_from=today),
            EarnRule(
                card_id=card.id,
                base_or_bonus=BaseOrBonus.BASE,
                multiplier=Decimal("1.0000"),
                match_type=EarnMatchType.BASE,
                valid_from=past,
            ),
            EarnRule(
                card_id=card.id,
                base_or_bonus=BaseOrBonus.BONUS,
                multiplier=Decimal("4"),
                match_type=EarnMatchType.CATEGORY,
                category_id=cat.category.id,
                cap_group_id=cap.id,
                valid_from=past,
            ),
            # Not yet in force.
            EarnRule(
                card_id=card.id,
                base_or_bonus=BaseOrBonus.BONUS,
                multiplier=Decimal("9"),
                match_type=EarnMatchType.CATEGORY,
                category_id=cat.category.id,
                valid_from=future,
            ),
            CardCredit(
                card_id=card.id,
                key="dining-credit",
                name="Dining credit",
                amount_cents=1000,
                frequency=CreditFrequency.MONTHLY,
                reset_basis=ResetBasis.CALENDAR,
                enrollment_required=True,
                valid_from=past,
            ),
            RotatingCalendar(
                card_id=card.id,
                year=today.year,
                quarter=(today.month - 1) // 3 + 1,
                category_ids=[cat.category.id],
                merchant_ids=[],
                activation_deadline=today + timedelta(days=30),
            ),
            SignupBonus(
                card_id=card.id,
                reward_points=100_000,
                program_id=cat.program.id,
                min_spend_cents=800_000,
                window_days=180,
                valid_from=past,
            ),
        ]
    )
    await session.commit()

    app = app_factory()
    app.state.sessionmaker = sessionmaker
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://t") as c:
        resp = await c.get("/api/v1/catalog/cards")
    assert resp.status_code == 200
    body = resp.json()
    assert body["disclaimer"] == "Card terms change. Verify with the issuer before applying."
    assert [c["slug"] for c in body["cards"]] == ["test-card"]
    got = body["cards"][0]
    assert got["last_verified_on"] == today.isoformat()
    assert got["issuer"] == "Test Bank"
    assert got["program"] == {
        "slug": "test-points",
        "name": "Test Points",
        "kind": "points",
        "default_cpp": "1.25",
    }
    assert got["annual_fee_cents"] == 32500
    assert [(e["multiplier"], e["category"]) for e in got["earn"]] == [("4", "Dining"), ("1", None)]
    assert got["earn"][0]["cap_cents"] == 5_000_000
    assert got["earn"][0]["cap_period"] == "calendar_year"
    assert got["credits"][0]["name"] == "Dining credit"
    assert got["signup_bonus"]["reward_points"] == 100_000
    assert got["rotating"]["categories"] == ["Dining"]
    assert got["rotating"]["activation_deadline"] == (today + timedelta(days=30)).isoformat()
    # Never anything that could identify an account.
    assert not {"number", "last4", "cvv", "expiration"} & set(got)
