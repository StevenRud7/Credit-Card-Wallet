"""Regression: a catalog card with a lifetime cap (a promo's total limit, e.g. Peloton's
$5,000) must list and show without a server error (the API schema lacked "lifetime")."""

from __future__ import annotations

from collections.abc import Callable
from datetime import date
from decimal import Decimal

import httpx
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models import CapGroup, CardFee, EarnRule
from app.models.enums import BaseOrBonus, CapPeriod, DataStatus, EarnMatchType
from tests.db.conftest import make_catalog

VERIFIED = date(2026, 12, 12)


async def test_lifetime_cap_lists_and_shows(
    app_factory: Callable[..., FastAPI],
    session: AsyncSession,
    sessionmaker: async_sessionmaker[AsyncSession],
) -> None:
    cat = await make_catalog(session)
    cat.card.data_status = DataStatus.VERIFIED
    cat.card.last_verified_on = VERIFIED
    cap = CapGroup(
        card_id=cat.card.id,
        key="offer",
        cap_amount_cents=500000,
        period=CapPeriod.LIFETIME,
        rate_after_cap=Decimal(1),
        valid_from=VERIFIED,
    )
    session.add_all([cap, CardFee(card_id=cat.card.id, annual_fee_cents=0, valid_from=VERIFIED)])
    await session.flush()
    session.add(
        EarnRule(
            card_id=cat.card.id,
            base_or_bonus=BaseOrBonus.BONUS,
            multiplier=Decimal(10),
            match_type=EarnMatchType.CATEGORY,
            category_id=cat.category.id,
            cap_group_id=cap.id,
            valid_from=VERIFIED,
        )
    )
    await session.commit()
    app = app_factory(auth_mode="dev_local")
    app.state.sessionmaker = sessionmaker
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://testserver"
    ) as client:
        listed = await client.get("/api/v1/catalog/cards")
        assert listed.status_code == 200, listed.text
        earn = listed.json()["cards"][0]["earn"][0]
        assert (earn["cap_cents"], earn["cap_period"]) == (500000, "lifetime")
        detail = await client.get(f"/api/v1/catalog/cards/{cat.card.slug}")
        assert detail.status_code == 200, detail.text
