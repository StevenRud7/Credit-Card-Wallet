"""The engine loader carries fees, credits, sign-up bonuses and member ids (Phase 2 inputs),
backfilled like earn rules, and the fee check runs on what it loads."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from sqlalchemy.ext.asyncio import AsyncSession

from app.domain import types as d
from app.domain.fees import fee_check
from app.models import CardCredit, CardFee, EarnRule, SignupBonus, UserCard
from app.models.enums import BaseOrBonus, CreditFrequency, DataStatus, EarnMatchType, ResetBasis
from app.services.engine_loader import load_context, load_wallet
from tests.db.conftest import make_catalog, make_user

VERIFIED = date(2026, 12, 12)


async def test_loader_carries_value_terms(session: AsyncSession) -> None:
    cat = await make_catalog(session)
    card = cat.card
    card.data_status = DataStatus.VERIFIED
    card.last_verified_on = VERIFIED
    session.add_all(
        [
            EarnRule(
                card_id=card.id,
                base_or_bonus=BaseOrBonus.BASE,
                multiplier=Decimal(2),
                match_type=EarnMatchType.BASE,
                valid_from=VERIFIED,
            ),
            CardFee(
                card_id=card.id,
                annual_fee_cents=9500,
                first_year_fee_cents=0,
                valid_from=VERIFIED,
            ),
            CardCredit(
                card_id=card.id,
                key="dining",
                name="Dining credit",
                amount_cents=1000,
                frequency=CreditFrequency.MONTHLY,
                reset_basis=ResetBasis.CALENDAR,
                valid_from=VERIFIED,
            ),
            SignupBonus(
                card_id=card.id,
                reward_points=60000,
                program_id=cat.program.id,
                min_spend_cents=400000,
                window_days=90,
                valid_from=VERIFIED,
            ),
            SignupBonus(
                card_id=card.id,
                reward_points=80000,
                program_id=cat.program.id,
                min_spend_cents=400000,
                window_days=90,
                is_public_offer=False,
                valid_from=VERIFIED,
            ),
        ]
    )
    user_id, member_id = await make_user(session, "Ada")
    session.add(
        UserCard(user_id=user_id, member_id=member_id, card_id=card.id, opened_on=date(2025, 3, 1))
    )
    await session.commit()

    wallet = await load_wallet(session, user_id)
    terms = wallet[0].card
    assert wallet[0].member_id == str(member_id)
    # First verified terms are backfilled (no start date), like earn rules.
    assert terms.fees == (d.Fee(9500, 0, date.min, None),)
    assert [(c.key, c.amount_cents, c.frequency, c.valid_from) for c in terms.credits] == [
        ("dining", 1000, d.CreditFrequency.MONTHLY, date.min)
    ]
    # Only the public offer.
    assert [(b.points, b.program) for b in terms.signup_bonuses] == [(60000, "test-points")]

    ctx = await load_context(session, user_id)
    check = fee_check(wallet[0].id, wallet, [], ctx, date(2026, 12, 14))
    # The next fee is the March 1, 2027 anniversary at the regular $95.
    assert check.next_fee_date == date(2027, 3, 1)
    assert check.next_fee_cents == 9500
