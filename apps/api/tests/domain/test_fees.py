"""Annual fee check (fees.py)."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

import pytest
from hypothesis import given, settings

from app.domain.fees import (
    cardmember_year_index,
    fee_check,
    fee_for_year,
    fee_terms_on,
    next_fee_date,
    ongoing_fee_cents,
)
from app.domain.types import Fee, PointsAward, PoolingRule, Transaction, WalletCard
from tests.domain.builders import base, card, ctx, rule, spend, wallet_card
from tests.domain.test_properties import scenarios

D = Decimal
AS_OF = date(2026, 12, 13)


def test_fee_rows_by_date_and_first_year() -> None:
    terms = card(
        base(),
        fees=(
            Fee(9500, 0, valid_from=date(2026, 1, 1), valid_to=date(2027, 1, 1)),
            Fee(12500, valid_from=date(2027, 1, 1)),
        ),
    )
    # Before every row: the earliest row (first terms backfilled).
    assert fee_terms_on(terms, date(2020, 1, 1)) == terms.fees[0]
    assert ongoing_fee_cents(terms, date(2027, 6, 1)) == 12500
    assert fee_for_year(terms, date(2026, 3, 1), 0) == 0  # first-year waiver
    assert fee_for_year(terms, date(2026, 3, 1), 1) == 12500  # posts 2027-03-01
    assert fee_for_year(card(base()), date(2026, 3, 1), 1) == 0  # no fee rows
    assert fee_terms_on(card(base(), fees=(Fee(1, valid_to=date(2020, 1, 1)),)), AS_OF) is None


def test_cardmember_years_and_next_fee_dates() -> None:
    assert cardmember_year_index(date(2024, 2, 29), date(2025, 2, 27)) == 0
    assert cardmember_year_index(date(2024, 2, 29), date(2025, 2, 28)) == 1
    wc = wallet_card(card(base()), opened=date(2024, 2, 29))
    assert next_fee_date(wc, date(2026, 12, 13)) == date(2027, 2, 28)
    # A fee posting today belongs to the year that started today: next is a year away.
    assert next_fee_date(wc, date(2027, 2, 28)) == date(2028, 2, 29)
    closing = wallet_card(card(base()), opened=date(2024, 2, 29), closed_on=date(2027, 1, 1))
    assert next_fee_date(closing, AS_OF) is None
    with pytest.raises(ValueError, match="before the card was opened"):
        cardmember_year_index(date(2024, 1, 2), date(2024, 1, 1))


def _wallet() -> list[WalletCard]:
    premium = card(
        rule("category", 4, category="dining"),
        base(),
        fees=(Fee(25000),),
        awards=(PointsAward("n", "Night", "pts", 10000, unlock_spend_cents=100000),),
        slug="premium",
        program="pts",
    )
    return [
        wallet_card(premium, "p", opened=date(2025, 1, 10)),
        wallet_card(card(base(2), slug="flat"), "f"),
    ]


def test_award_counts_only_when_unlocked_and_used() -> None:
    wallet = _wallet()
    small = [Transaction("a", spend(date(2026, 5, 1), 500, "dining"), "p")]
    big = [Transaction("a", spend(date(2026, 5, 1), 1500, "dining"), "p")]
    locked = fee_check("p", wallet, small, ctx(), AS_OF)
    assert locked.trailing_12_months.awards_cents == 0
    assert any("Night not earned: needs $1,000" in r for r in locked.reasons)
    unlocked = fee_check("p", wallet, big, ctx(), AS_OF)
    assert unlocked.trailing_12_months.awards_cents == 15000  # 10,000 x 1.5c
    unused = fee_check("p", wallet, big, ctx(), AS_OF, awards_used={"n": False})
    assert unused.trailing_12_months.awards_cents == 0


def test_first_year_card_is_flagged_and_checks_validate_input() -> None:
    wallet = _wallet()
    result = fee_check("p", wallet, [], ctx(), date(2025, 6, 1))
    assert any("Only spending since 2025-01-10" in r for r in result.reasons)
    assert result.cardmember_year.start == date(2025, 1, 10)
    assert not result.earns_its_fee
    with pytest.raises(ValueError, match="not in the wallet"):
        fee_check("zzz", wallet, [], ctx(), AS_OF)
    with pytest.raises(ValueError, match="not open"):
        fee_check("p", wallet, [], ctx(), date(2024, 1, 1))


def test_marginal_value_includes_pooling_it_unlocks() -> None:
    sapphire = card(base(), fees=(Fee(9500),), slug="sapphire", program="pts")
    freedom = card(
        rule("category", 3, category="dining"),
        base(),
        pooling=(PoolingRule("pts", frozenset({"sapphire"})),),
        slug="freedom",
    )
    wallet = [wallet_card(sapphire, "s"), wallet_card(freedom, "fr")]
    txns = [Transaction("t", spend(date(2026, 6, 1), 1000, "dining"), "fr")]
    result = fee_check("s", wallet, txns, ctx(), AS_OF)
    # The Sapphire earns nothing itself, but makes the Freedom's 3,000 points worth 1.5c
    # instead of 1c: +1500.
    assert result.trailing_12_months.rewards_cents == 0
    assert result.trailing_12_months.marginal_rewards_cents == 1500
    assert result.trailing_12_months.net_cents == 1500 - 9500


@settings(max_examples=60, deadline=None)
@given(scenarios())
def test_marginal_net_is_at_least_minus_the_fee(
    case: tuple[list[WalletCard], list[Transaction]],
) -> None:
    # Purchases only: a refund of a purchase from before the window legitimately makes
    # a card's value in the window negative.
    wallet, txns = case[0], [t for t in case[1] if t.spend.amount_cents > 0]
    on = date(2026, 12, 31)
    for w in wallet:
        if w.is_open_on(on):
            result = fee_check(w.id, wallet, txns, ctx(), on)
            for window in (result.trailing_12_months, result.cardmember_year):
                assert window.marginal_rewards_cents >= 0
                assert window.net_cents >= -window.fee_cents
