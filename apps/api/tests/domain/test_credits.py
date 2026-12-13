"""Statement credits (credits.py): periods, usage, unlocking, expected value."""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal

import pytest
from hypothesis import given
from hypothesis import strategies as st

from app.domain.credits import (
    award_value_cents,
    credit_period,
    credit_statuses,
    expected_yearly_benefits_cents,
    expected_yearly_cents,
    periods_per_year,
    used_in_window,
    yearly_award_cents,
    yearly_value_cents,
)
from app.domain.types import (
    Credit,
    CreditFrequency,
    PointsAward,
    ResetBasis,
    Transaction,
)
from tests.domain.builders import base, card, ctx, spend, wallet_card

D = Decimal
F = CreditFrequency
CAL, CM = ResetBasis.CALENDAR, ResetBasis.CARDMEMBER_YEAR


def credit(freq: F, basis: ResetBasis = CAL, **kw: object) -> Credit:
    return Credit("c", "Credit", 1000, freq, basis, **kw)  # type: ignore[arg-type]


@pytest.mark.parametrize(
    ("freq", "basis", "opened", "on", "start", "end"),
    [
        (F.MONTHLY, CAL, date(2025, 5, 9), date(2026, 2, 14), date(2026, 2, 1), date(2026, 3, 1)),
        (F.QUARTERLY, CAL, date(2025, 5, 9), date(2026, 5, 31), date(2026, 4, 1), date(2026, 7, 1)),
        (F.SEMIANNUAL, CAL, date(2025, 5, 9), date(2026, 7, 1), date(2026, 7, 1), date(2027, 1, 1)),
        (F.ANNUAL, CAL, date(2025, 5, 9), date(2026, 12, 31), date(2026, 1, 1), date(2027, 1, 1)),
        (F.ANNUAL, CM, date(2025, 5, 9), date(2026, 5, 8), date(2025, 5, 9), date(2026, 5, 9)),
        (F.ANNUAL, CM, date(2025, 5, 9), date(2026, 5, 9), date(2026, 5, 9), date(2027, 5, 9)),
        (F.QUARTERLY, CM, date(2025, 5, 9), date(2026, 2, 8), date(2025, 11, 9), date(2026, 2, 9)),
        (F.MONTHLY, CM, date(2025, 1, 31), date(2025, 2, 28), date(2025, 2, 28), date(2025, 3, 31)),
        (F.MONTHLY, CM, date(2025, 1, 31), date(2025, 2, 27), date(2025, 1, 31), date(2025, 2, 28)),
        # Feb 29 open date: anniversaries on Feb 28 in other years.
        (F.ANNUAL, CM, date(2024, 2, 29), date(2027, 2, 27), date(2026, 2, 28), date(2027, 2, 28)),
        (F.ANNUAL, CM, date(2024, 2, 29), date(2028, 2, 29), date(2028, 2, 29), date(2029, 2, 28)),
    ],
)
def test_periods(
    *, freq: F, basis: ResetBasis, opened: date, on: date, start: date, end: date
) -> None:
    assert credit_period(credit(freq, basis), on, opened) == (start, end)


def test_every_n_years_periods() -> None:
    cal = credit(F.EVERY_N_YEARS, CAL, every_n_years=4)
    cm = credit(F.EVERY_N_YEARS, CM, every_n_years=4)
    opened = date(2025, 6, 15)
    assert credit_period(cal, date(2028, 12, 31), opened) == (date(2025, 1, 1), date(2029, 1, 1))
    assert credit_period(cal, date(2029, 1, 1), opened) == (date(2029, 1, 1), date(2033, 1, 1))
    assert credit_period(cm, date(2029, 6, 14), opened) == (date(2025, 6, 15), date(2029, 6, 15))
    assert credit_period(cm, date(2029, 6, 15), opened) == (date(2029, 6, 15), date(2033, 6, 15))


def test_period_before_opening_is_an_error() -> None:
    with pytest.raises(ValueError, match="before the card was opened"):
        credit_period(credit(F.MONTHLY), date(2025, 1, 1), date(2025, 2, 1))


@given(
    st.sampled_from(list(F)),
    st.sampled_from([CAL, CM]),
    st.dates(date(2020, 1, 1), date(2030, 12, 31)),
    st.integers(0, 4000),
)
def test_periods_contain_the_date_and_chain(
    freq: F, basis: ResetBasis, opened: date, offset: int
) -> None:
    c = credit(freq, basis, every_n_years=3 if freq is F.EVERY_N_YEARS else None)
    on = opened + timedelta(days=offset)
    start, end = credit_period(c, on, opened)
    assert start <= on < end
    # The next period starts exactly where this one ends.
    assert credit_period(c, end, opened)[0] == end


def test_yearly_and_expected_values() -> None:
    monthly = Credit("m", "M", 1000, F.MONTHLY)
    entry = Credit("e", "E", 12000, F.EVERY_N_YEARS, every_n_years=4)
    assert periods_per_year(monthly) == 12
    assert yearly_value_cents(monthly) == 12000
    assert yearly_value_cents(entry) == 3000
    assert expected_yearly_cents(monthly) == 6000  # default 50%
    assert expected_yearly_cents(monthly, D(25)) == 3000
    with pytest.raises(ValueError, match="usage_pct"):
        expected_yearly_cents(monthly, D(101))


def test_award_values_use_cpp_overrides() -> None:
    award = PointsAward("n", "Night", "pts", 40000)
    assert award_value_cents(award, ctx()) == 60000  # 40,000 x 1.5c
    assert award_value_cents(award, ctx(pts="1")) == 40000
    assert yearly_award_cents(award, ctx()) == 60000


def test_expected_benefits_count_unlocked_ones_only() -> None:
    terms = card(
        base(),
        credits=(
            Credit("a", "A", 10000, F.ANNUAL),
            Credit("u", "U", 10000, F.ANNUAL, unlock_spend_cents=500000),
            Credit("old", "Old", 9999, F.ANNUAL, valid_to=date(2026, 1, 1)),
        ),
        awards=(PointsAward("n", "Night", "pts", 10000, unlock_spend_cents=500000),),
    )
    on = date(2026, 6, 1)
    assert expected_yearly_benefits_cents(terms, on, ctx(), D(50)) == 5000
    # 5000 + 5000 (credit unlocked) + 15000 x 50% (award)
    assert expected_yearly_benefits_cents(terms, on, ctx(), D(50), 500000) == 17500


def test_statuses_cover_usage_locking_and_closed_cards() -> None:
    terms = card(
        base(),
        credits=(
            Credit("ride", "Rides", 1500, F.MONTHLY),
            Credit("tb", "Travel bank", 10000, F.ANNUAL, unlock_spend_cents=100000),
        ),
    )
    wc = wallet_card(terms, "w", opened=date(2025, 1, 1))
    txns = [
        Transaction("a", spend(date(2025, 12, 1), 5000), "w"),  # last year: doesn't count
        Transaction("b", spend(date(2026, 2, 1), 700), "w"),
        Transaction("c", spend(date(2026, 2, 1), 900), "other"),  # another card
    ]
    on = date(2026, 3, 15)
    used = {("ride", date(2026, 3, 1)): 500, ("ride", date(2026, 2, 1)): 1500}
    ride, tb = credit_statuses(wc, on, used, txns)
    assert (ride.used_cents, ride.left_cents, ride.next_reset) == (500, 1000, date(2026, 4, 1))
    assert tb.locked
    assert tb.left_cents == 0
    assert tb.year_spend_cents == 70000
    assert any("Locked until you spend $1,000" in r for r in tb.reasons)
    closed = wallet_card(terms, "w", opened=date(2025, 1, 1), closed_on=on)
    assert credit_statuses(closed, on, used, txns) == ()
    with pytest.raises(ValueError, match="negative"):
        credit_statuses(wc, on, {("ride", date(2026, 3, 1)): -1}, txns)


def test_used_in_window_counts_periods_starting_inside() -> None:
    credits = [Credit("m", "M", 1000, F.MONTHLY)]
    used = {
        ("m", date(2025, 12, 1)): 1000,
        ("m", date(2026, 1, 1)): 2500,  # capped at 1000
        ("m", date(2026, 2, 1)): 300,
        ("x", date(2026, 2, 1)): 300,  # unknown credit
    }
    assert used_in_window(credits, used, date(2025, 12, 14), date(2026, 12, 13)) == {"m": 1300}
