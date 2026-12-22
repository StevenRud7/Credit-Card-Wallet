"""Sign-up bonus tracker (signup_bonus.py)."""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal

import pytest

from app.domain.signup_bonus import (
    BonusStatus,
    average_daily_cents,
    bonus_for,
    bonus_progress,
    bonus_value_cents,
)
from app.domain.types import PoolingRule, SignupBonus, Transaction
from tests.domain.builders import base, card, ctx, spend, wallet_card

D = Decimal
OPENED = date(2026, 1, 1)
BONUS = SignupBonus(300000, 90, cents=20000)


def test_met_on_is_the_day_the_running_total_crosses() -> None:
    wc = wallet_card(card(base(), signup_bonuses=(BONUS,)), "s", opened=OPENED)
    txns = [
        Transaction("a", spend(date(2026, 1, 5), 2000), "s"),
        Transaction("b", spend(date(2026, 2, 5), 1500), "s"),
        Transaction("c", spend(date(2026, 2, 6), -1000), "s"),
    ]
    result = bonus_progress(wc, txns, ctx(), date(2026, 3, 1))
    assert result.status is BonusStatus.MET
    assert result.met_on == date(2026, 2, 5)
    assert result.progress_cents == 250000  # net, after the refund
    assert result.remaining_cents == 0
    assert result.deadline == date(2026, 3, 31)  # Jan 1 is day 1 of 90
    assert result.value_cents == 20000


def test_at_risk_without_enough_spending_and_deadline_day() -> None:
    wc = wallet_card(card(base(), signup_bonuses=(BONUS,)), "s", opened=OPENED)
    txns = [Transaction("a", spend(date(2026, 1, 5), 100), "s")]
    risk = bonus_progress(wc, txns, ctx(), date(2026, 2, 1))
    assert risk.status is BonusStatus.AT_RISK
    # 100 dollars over 28 days (Jan 5 .. Feb 1): 10000 // 28 = 357 a day.
    assert risk.average_daily_cents == 357
    assert risk.average_window_days == 28
    assert any(r.startswith("At risk") for r in risk.reasons)
    last_day = bonus_progress(wc, txns, ctx(), date(2026, 3, 31))
    # On the deadline the whole remainder is due today.
    assert last_day.days_left == 0
    assert last_day.required_daily_cents == 290000
    assert last_day.status is BonusStatus.AT_RISK


def test_no_spending_and_errors() -> None:
    wc = wallet_card(card(base(), signup_bonuses=(BONUS,)), "s", opened=OPENED)
    result = bonus_progress(wc, [], ctx(), date(2026, 1, 10))
    assert result.average_daily_cents == 0
    assert result.projected_met_on is None
    with pytest.raises(ValueError, match="no sign-up bonus"):
        bonus_progress(wallet_card(card(base()), "x", opened=OPENED), [], ctx(), OPENED)
    with pytest.raises(ValueError, match="before the card was opened"):
        bonus_progress(wc, [], ctx(), OPENED - timedelta(days=1))
    with pytest.raises(ValueError, match="points, cents or a rewards match"):
        SignupBonus(1, 1)
    with pytest.raises(ValueError, match="either points or cents"):
        SignupBonus(1, 1, points=1, cents=1, program="cash")


def test_offer_in_effect_on_the_open_date() -> None:
    old = SignupBonus(1, 90, cents=100, valid_to=date(2026, 1, 1))
    new = SignupBonus(1, 90, cents=200, valid_from=date(2026, 1, 1))
    wc = wallet_card(card(base(), signup_bonuses=(old, new)), "s", opened=OPENED)
    assert bonus_for(wc) == new
    early = wallet_card(card(base(), signup_bonuses=(new,)), "s", opened=date(2025, 1, 1))
    assert bonus_for(early) == new  # first terms apply before they were recorded


def test_points_bonus_follows_pooling() -> None:
    bonus = SignupBonus(1, 90, points=20000, program="cash")
    freedom = card(
        base(), signup_bonuses=(bonus,), pooling=(PoolingRule("pts", frozenset({"sap"})),)
    )
    wc = wallet_card(freedom, "f", opened=OPENED)
    sapphire = wallet_card(card(base(), slug="sap", program="pts"), "s", opened=OPENED)
    assert bonus_value_cents(bonus, wc, ctx(), OPENED) == 20000
    assert bonus_value_cents(bonus, wc, ctx(), OPENED, [sapphire]) == 30000


def test_average_uses_up_to_90_days() -> None:
    txns = [
        Transaction("a", spend(date(2026, 1, 1), 900), None),
        Transaction("b", spend(date(2026, 6, 1), 90), None),
    ]
    assert average_daily_cents(txns, date(2026, 6, 29)) == (100, 90)
    assert average_daily_cents([], date(2026, 6, 29)) == (0, 0)
