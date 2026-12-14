"""The next-card schedule (domain/planner/schedule.py) and its fit valuer (value.py)."""

from __future__ import annotations

from collections.abc import Mapping
from datetime import date, timedelta
from decimal import Decimal

import pytest

from app.domain.planner.rules import Account, History, Product, Status
from app.domain.planner.schedule import (
    BonusOffer,
    Candidate,
    CandidateValue,
    MonthStatus,
    Plan,
    PlannerSettings,
    Valuer,
    pause_window,
    plan,
    score_ok,
)
from app.domain.planner.value import fit_valuer, yearly_spending
from app.domain.types import Spend, Transaction
from tests.domain.builders import base, card, ctx, wallet_card

ON = date(2026, 12, 14)
A = Product("a-card", "A Card", "bank-a")
B = Product("b-card", "B Card", "bank-b")


def flat(value: int, bonus: int = 0) -> CandidateValue:
    return CandidateValue(
        marginal_rewards_cents=Decimal(value),
        annual_fee_cents=0,
        first_year_fee_cents=0,
        bonus=BonusOffer(Decimal(bonus), 100000, 90) if bonus else None,
    )


def fixed(values: Mapping[str, CandidateValue]) -> Valuer:
    def valuer(picked: tuple[str, ...]) -> Mapping[str, CandidateValue]:
        return {k: v for k, v in values.items() if k not in picked}

    return valuer


def run(
    values: Mapping[str, CandidateValue],
    settings: PlannerSettings | None = None,
    history: History | None = None,
    candidates: list[Candidate] | None = None,
    months: int = 12,
) -> Plan:
    return plan(
        candidates=candidates or [Candidate(A), Candidate(B)],
        valuer=fixed(values),
        history=history or History(),
        rules=[],
        settings=settings or PlannerSettings(),
        as_of=ON,
        months=months,
        yearly_spend_cents=2400000,
    )


def test_picks_by_value_with_default_spacing() -> None:
    result = run({"a-card": flat(5000), "b-card": flat(9000)})
    assert [(p.slug, p.apply_on) for p in result.picks] == [
        ("b-card", ON),
        # 90 days after 2026-12-14.
        ("a-card", date(2027, 3, 14)),
    ]
    assert result.months[1].status is MonthStatus.SPACING
    assert len(result.months) == 12


def test_yearly_limit_from_recent_cards() -> None:
    recent = History(
        accounts=tuple(Account(Product(None, "Old", None), date(2026, m, 1)) for m in (1, 2, 3))
    )
    settings = PlannerSettings(max_new_per_year=3, spacing_days=0)
    result = run({"a-card": flat(5000)}, settings, recent)
    # Three new cards in the last 12 months: the next once 2026-01-01 is 12 months old.
    assert result.picks[0].apply_on == date(2027, 1, 1)
    assert result.months[0].status is MonthStatus.YEARLY_LIMIT
    assert "Yearly limit: 3 new cards" in result.months[0].notes[0]


def test_zero_cards_a_year_never_picks() -> None:
    result = run({"a-card": flat(5000)}, PlannerSettings(max_new_per_year=0))
    assert result.picks == ()
    assert {m.status for m in result.months} == {MonthStatus.YEARLY_LIMIT}


def test_score_range_filters_only_when_both_are_known() -> None:
    needs = Candidate(A, min_score_range="740-799")
    assert not score_ok(PlannerSettings(score_range="670-739"), needs)
    assert score_ok(PlannerSettings(score_range="800+"), needs)
    assert score_ok(PlannerSettings(score_range="unknown"), needs)
    assert score_ok(PlannerSettings(score_range="580-669"), Candidate(A))
    result = run({"a-card": flat(5000)}, PlannerSettings(score_range="670-739"), candidates=[needs])
    assert result.picks == ()
    assert "Usually needs a credit score of 740-799" in result.candidates[0].why_not_now[0]


def test_no_value_no_pick() -> None:
    value = CandidateValue(Decimal(1000), 9500, 9500)
    result = run({"a-card": value}, candidates=[Candidate(A)])
    assert result.picks == ()
    assert result.candidates[0].why_not_now[-1].startswith("Doesn't add value: about -$85")


def test_pause_window_only_for_a_loan_ahead() -> None:
    assert pause_window(PlannerSettings(loan_date=date(2026, 1, 1)), ON) is None
    assert pause_window(PlannerSettings(loan_date=date(2027, 8, 31), pause_months=6), ON) == (
        date(2027, 2, 28),
        date(2027, 8, 31),
    )
    with pytest.raises(ValueError, match="negative"):
        PlannerSettings(spacing_days=-1)


def test_valuer_sees_planned_cards() -> None:
    calls: list[tuple[str, ...]] = []

    def valuer(picked: tuple[str, ...]) -> Mapping[str, CandidateValue]:
        calls.append(picked)
        # Once A is planned, B overlaps it and adds nothing.
        return {"b-card": flat(0 if picked else 8000)} | (
            {} if "a-card" in picked else {"a-card": flat(9000)}
        )

    result = plan(
        candidates=[Candidate(A), Candidate(B)],
        valuer=valuer,
        history=History(),
        rules=[],
        settings=PlannerSettings(),
        as_of=ON,
        months=6,
        yearly_spend_cents=1000,
    )
    assert [p.slug for p in result.picks] == ["a-card"]
    assert ("a-card",) in calls
    b = next(c for c in result.candidates if c.slug == "b-card")
    assert b.status is Status.ALLOWED
    assert b.planned_on is None


def test_yearly_spending_scales_part_years_up() -> None:
    txns = [
        Transaction(f"t{i}", Spend(date(2026, 11, 15) + timedelta(days=i), 10000, "dining"))
        for i in range(30)
    ]
    # 2026-11-15 .. 2026-12-14 is 30 days of a 365-day period: x 365/30.
    spending = yearly_spending(txns, None, ON)
    assert spending.scale == Decimal(365) / Decimal(30)
    assert spending.yearly_cents == int(Decimal(300000) * Decimal(365) / Decimal(30))
    full = yearly_spending(None, {"dining": 1200000}, ON)
    assert (full.yearly_cents, full.scale) == (1200000, Decimal(1))


def test_fit_valuer_values_against_wallet_and_picks() -> None:
    one = card(base(1), slug="one")
    two = card(base(2), slug="two")
    three = card(base(3), slug="three")
    wallet = [wallet_card(one, "W", date(2020, 1, 1))]
    valuer = fit_valuer(
        {"two": two, "three": three},
        wallet,
        ctx(),
        ON,
        member_id=None,
        profile={"dining": 1200000},
    )
    first = valuer(())
    assert first["two"].marginal_rewards_cents == Decimal(12000)
    assert first["three"].marginal_rewards_cents == Decimal(24000)
    after = valuer(("three",))
    assert set(after) == {"two"}
    assert after["two"].marginal_rewards_cents == Decimal(0)
