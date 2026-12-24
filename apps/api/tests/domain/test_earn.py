"""Unit tests for earn.py, periods.py and valuation.py."""

from __future__ import annotations

from dataclasses import replace
from datetime import date

import pytest

from app.domain.earn import CapLedger, EarnResult, category_lineage, earn
from app.domain.periods import anniversary, period_start, quarter_of
from app.domain.types import CapPeriod, ChoiceSelection, Exclusion, RotatingQuarter
from app.domain.valuation import effective_cpp, points_for
from tests.domain.builders import D, base, cap, card, ctx, rule, spend, wallet_card

DAY = date(2026, 5, 15)


def run(terms_or_wc: object, s: object, ledger: CapLedger | None = None, wallet: object = None):  # type: ignore[no-untyped-def]
    wc = terms_or_wc if hasattr(terms_or_wc, "opened_on") else wallet_card(terms_or_wc)  # type: ignore[arg-type]
    return earn(s, wc, wallet or [wc], ctx(), ledger or CapLedger())  # type: ignore[arg-type]


# ---- valuation & periods ----


def test_effective_cpp_prefers_override() -> None:
    assert effective_cpp("pts", ctx()) == D("1.5")
    assert effective_cpp("pts", ctx(pts="2.1")) == D("2.1")
    with pytest.raises(KeyError):
        effective_cpp("nope", ctx())


def test_points_are_exact_decimals() -> None:
    assert points_for(1234, D("1.5")) == D("18.51")


@pytest.mark.parametrize(
    ("period", "on", "expected"),
    [
        (CapPeriod.MONTH, date(2026, 5, 31), date(2026, 5, 1)),
        (CapPeriod.QUARTER, date(2026, 6, 30), date(2026, 4, 1)),
        (CapPeriod.QUARTER, date(2026, 10, 1), date(2026, 10, 1)),
        (CapPeriod.CALENDAR_YEAR, date(2026, 12, 31), date(2026, 1, 1)),
        (CapPeriod.CARDMEMBER_YEAR, date(2026, 3, 14), date(2025, 3, 15)),
        (CapPeriod.CARDMEMBER_YEAR, date(2026, 3, 15), date(2026, 3, 15)),
    ],
)
def test_period_start(period: CapPeriod, on: date, expected: date) -> None:
    assert period_start(period, on, opened_on=date(2024, 3, 15)) == expected


def test_leap_day_anniversary() -> None:
    assert anniversary(date(2024, 2, 29), 2026) == date(2026, 2, 28)
    assert anniversary(date(2024, 2, 29), 2028) == date(2028, 2, 29)
    assert quarter_of(date(2026, 11, 2)) == 4


def test_category_lineage() -> None:
    assert category_lineage("airfare", ctx()) == {"airfare", "travel"}
    assert category_lineage("unknown", ctx()) == {"unknown"}


# ---- rule selection ----


def test_base_only() -> None:
    result = run(card(base(2)), spend(DAY, 50))
    assert result.points == D(100)
    assert result.value_cents == D(100)


def test_category_matches_children() -> None:
    terms = card(rule("category", 3, category="travel"), base())
    assert run(terms, spend(DAY, 100, "airfare")).points == D(300)
    assert run(terms, spend(DAY, 100, "dining")).points == D(100)


def test_precedence_merchant_over_category() -> None:
    terms = card(
        rule("category", 4, category="groceries"), rule("merchant", 2, merchant="costco"), base()
    )
    # Merchant-specific beats category, even at a lower multiplier (PROJECT_BRIEF 8.2).
    assert run(terms, spend(DAY, 100, merchant="costco")).points == D(200)
    assert run(terms, spend(DAY, 100, merchant="kroger")).points == D(400)


def test_portal_only_rules() -> None:
    terms = card(
        rule("portal", 5, category="travel"),
        rule("category", 10, category="hotels", portal_only=True),
        rule("category", 2, category="travel"),
        base(),
    )
    assert run(terms, spend(DAY, 100, "hotels")).points == D(200)
    # Portal (precedence 4) beats the portal-only category rule (precedence 2).
    assert run(terms, spend(DAY, 100, "hotels", via_portal=True)).points == D(500)
    assert run(terms, spend(DAY, 100, "airfare", via_portal=True)).points == D(500)


def test_effective_dating_is_exclusive_at_valid_to() -> None:
    terms = card(
        rule("category", 3, category="dining", valid_to=date(2026, 7, 1)),
        rule("category", 4, category="dining", valid_from=date(2026, 7, 1)),
        base(),
    )
    assert run(terms, spend(date(2026, 6, 30), 100, "dining")).points == D(300)
    assert run(terms, spend(date(2026, 7, 1), 100, "dining")).points == D(400)


def test_exclusion_by_merchant_category_and_merchant() -> None:
    terms = card(
        rule("category", 4, category="groceries"),
        base(),
        exclusions=(Exclusion(category="superstores"), Exclusion(merchant="target")),
    )
    excluded = run(terms, spend(DAY, 100, merchant="walmart", merchant_category="superstores"))
    assert excluded.points == D(100)
    assert any("exclude superstores" in n for n in excluded.notes)
    assert run(terms, spend(DAY, 100, merchant="target")).points == D(100)
    assert run(terms, spend(DAY, 100, merchant="kroger")).points == D(400)


def test_apple_pay_rates_skip_bills() -> None:
    """Bills (no Apple Pay) earn the card-number rate, children included."""
    terms = card(base(), rule("base", 2, apple_pay_only=True))
    c = replace(
        ctx(),
        category_parents={**ctx().category_parents, "bills": None, "water": "bills"},
        no_apple_pay=frozenset({"bills"}),
        names={"bills": "Bills"},
    )
    wc = wallet_card(terms)

    def pts(category: str) -> EarnResult:
        return earn(spend(DAY, 100, category), wc, [wc], c, CapLedger())

    assert pts("dining").points == D(200)
    water = pts("water")
    assert water.points == D(100)
    assert "Apple Pay usually isn't possible for Bills" in water.notes


def test_rotating_requires_activation_and_quarter() -> None:
    terms = card(
        rule("rotating", 5, requires_activation=True),
        base(),
        rotating=(RotatingQuarter(2026, 2, categories=frozenset({"groceries"})),),
    )
    inactive = run(wallet_card(terms), spend(DAY, 100))
    assert inactive.points == D(100)
    assert any("Activate 2026 Q2" in n for n in inactive.notes)
    active = wallet_card(terms, activations=frozenset({(2026, 2)}))
    assert run(active, spend(DAY, 100)).points == D(500)
    assert run(active, spend(date(2026, 7, 1), 100)).points == D(100)  # Q3: no calendar


def test_rotating_by_merchant() -> None:
    terms = card(
        rule("rotating", 5),
        base(),
        rotating=(RotatingQuarter(2026, 2, merchants=frozenset({"amazon"})),),
    )
    assert run(terms, spend(DAY, 100, "online", merchant="amazon")).points == D(500)


def test_choice_category() -> None:
    terms = card(rule("choice", 3), base())
    wc = wallet_card(
        terms,
        choice_selections=(
            ChoiceSelection("gas", valid_to=date(2026, 6, 1)),
            ChoiceSelection("dining", valid_from=date(2026, 6, 1)),
        ),
    )
    assert run(wc, spend(DAY, 100, "gas")).points == D(300)
    assert run(wc, spend(date(2026, 6, 2), 100, "gas")).points == D(100)
    assert run(wc, spend(date(2026, 6, 2), 100, "dining")).points == D(300)


# ---- caps ----


def test_cap_split_and_overflow_to_next_rule() -> None:
    terms = card(
        rule("rotating", 5, cap_group="q"),
        rule("category", 3, category="dining"),
        base(),
        caps=(cap("q", 1500),),
        rotating=(RotatingQuarter(2026, 2, categories=frozenset({"dining"})),),
    )
    wc = wallet_card(terms)
    ledger = CapLedger()
    first = earn(spend(DAY, 1400, "dining"), wc, [wc], ctx(), ledger)
    ledger.apply(first.cap_deltas)
    crossing = earn(spend(DAY, 300, "dining"), wc, [wc], ctx(), ledger)
    # $100 at 5x, then $200 continues to the dining 3x rule (better than 1x after cap).
    assert [(s.amount_cents, s.multiplier) for s in crossing.segments] == [
        (10000, D(5)),
        (20000, D(3)),
    ]
    assert crossing.points == D(1100)


def test_rate_after_cap_is_a_floor() -> None:
    terms = card(
        rule("category", 6, category="groceries", cap_group="y"),
        base(1),
        caps=(cap("y", 100, "calendar_year", after=2),),
    )
    result = run(terms, spend(DAY, 150))
    assert result.points == D(600 + 100)


def test_shared_cap_between_rules() -> None:
    terms = card(
        rule("category", 5, category="gas", cap_group="shared"),
        rule("category", 5, category="dining", cap_group="shared"),
        base(),
        caps=(cap("shared", 100, "month"),),
    )
    wc = wallet_card(terms)
    ledger = CapLedger()
    ledger.apply(earn(spend(DAY, 80, "gas"), wc, [wc], ctx(), ledger).cap_deltas)
    dining = earn(spend(DAY, 50, "dining"), wc, [wc], ctx(), ledger)
    assert dining.points == D(20 * 5 + 30)


def test_caps_are_per_card_and_per_period() -> None:
    terms = card(
        rule("category", 5, category="groceries", cap_group="m"),
        base(),
        caps=(cap("m", 100, "month"),),
    )
    a, b = wallet_card(terms, "a"), wallet_card(terms, "b")
    ledger = CapLedger()
    ledger.apply(earn(spend(DAY, 100), a, [a, b], ctx(), ledger).cap_deltas)
    assert earn(spend(DAY, 10), a, [a, b], ctx(), ledger).points == D(10)
    assert earn(spend(DAY, 10), b, [a, b], ctx(), ledger).points == D(50)
    assert earn(spend(date(2026, 6, 1), 10), a, [a, b], ctx(), ledger).points == D(50)


def test_earn_does_not_mutate_ledger() -> None:
    terms = card(
        rule("category", 5, category="groceries", cap_group="m"),
        base(),
        caps=(cap("m", 100, "month"),),
    )
    ledger = CapLedger()
    run(terms, spend(DAY, 50), ledger)
    assert ledger.snapshot() == {}


def test_refund_reverses_purchase_exactly() -> None:
    terms = card(
        rule("category", 5, category="groceries", cap_group="m"),
        base(),
        caps=(cap("m", 500, "month"),),
    )
    wc = wallet_card(terms)
    ledger = CapLedger()
    total = D(0)
    for amount in ("700", "-700"):
        result = earn(spend(DAY, amount), wc, [wc], ctx(), ledger)
        ledger.apply(result.cap_deltas)
        total += result.points
    assert total == 0
    assert all(v == 0 for v in ledger.snapshot().values())


def test_missing_cap_group_is_a_data_error() -> None:
    terms = card(rule("category", 5, category="groceries", cap_group="ghost"), base())
    with pytest.raises(ValueError, match="ghost"):
        run(terms, spend(DAY, 10))


# ---- pooling ----


def test_pooling_requires_open_qualifying_card() -> None:
    from app.domain.types import PoolingRule

    freedom = card(
        rule("category", 3, category="dining"),
        base(),
        slug="freedom",
        program="cash",
        pooling=(PoolingRule("pts", frozenset({"sapphire"})),),
    )
    sapphire = card(base(), slug="sapphire", program="pts")
    fr = wallet_card(freedom, "fr")
    sp = wallet_card(sapphire, "sp", opened=date(2026, 6, 1), closed_on=date(2026, 9, 1))
    wallet = [fr, sp]
    before = earn(spend(date(2026, 5, 1), 100, "dining"), fr, wallet, ctx(), CapLedger())
    during = earn(spend(date(2026, 7, 1), 100, "dining"), fr, wallet, ctx(), CapLedger())
    after = earn(spend(date(2026, 9, 1), 100, "dining"), fr, wallet, ctx(), CapLedger())
    assert (before.program, before.value_cents) == ("cash", D(300))
    assert (during.program, during.value_cents) == ("pts", D(450))
    assert after.program == "cash"
