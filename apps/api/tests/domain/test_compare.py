"""Rate comparison (compare.py) and the spending basis (spending_basis.py)."""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal

from app.domain.compare import compare_rates, highlight, rate_categories, rate_highlights
from app.domain.fit import fit
from app.domain.spending_basis import FULL_CONFIDENCE_DAYS, spending_basis
from app.domain.types import PoolingRule, Transaction
from tests.domain.builders import base, cap, card, ctx, rule, spend, wallet_card

D = Decimal
ON = date(2026, 12, 31)
TOP = ["dining", "gas", "groceries"]


def test_rates_name_your_best_card_without_any_spending() -> None:
    flat = card(base(2), slug="flat-2")
    dining = card(rule("category", 3, category="dining"), base(), slug="dine-3")
    candidate = card(rule("category", 5, category="groceries"), base("1.5"), slug="grocer")
    wallet = [wallet_card(flat, "f"), wallet_card(dining, "d")]

    result = compare_rates(candidate, wallet, ctx(), ON, TOP)

    rows = {r.category: r for r in result.rows}
    groceries = rows["groceries"]
    assert groceries.candidate.cents_per_dollar == 5
    assert groceries.candidate.kind == "category"
    assert groceries.your_best is not None
    assert groceries.your_best.card_name == "Flat-2"
    assert groceries.your_best.cents_per_dollar == 2
    assert groceries.edge_cents_per_dollar == 3
    assert groceries.verdict == "better"
    assert rows["dining"].your_best is not None
    assert rows["dining"].your_best.card_name == "Dine-3"
    assert rows["dining"].verdict == "worse"  # 1.5 vs 3
    assert rows["gas"].verdict == "worse"  # 1.5 vs 2
    assert (result.better, result.same, result.worse) == (1, 0, 2)
    assert result.overlap_pct == D("66.67")
    # No spending: the biggest edge comes first.
    assert [r.category for r in result.rows] == ["groceries", "gas", "dining"]
    assert all(r.spend_cents == 0 for r in result.rows)


def test_spending_orders_rows_and_ties_are_same() -> None:
    flat = card(base(2), slug="flat-2")
    candidate = card(base(2), slug="also-2")
    result = compare_rates(
        candidate, [wallet_card(flat, "f")], ctx(), ON, TOP, spend={"gas": 500, "dining": 900}
    )
    assert [r.category for r in result.rows] == ["dining", "gas", "groceries"]
    assert {r.verdict for r in result.rows} == {"same"}
    assert result.overlap_pct == 100


def test_empty_wallet_and_points_value() -> None:
    candidate = card(rule("category", 4, category="dining"), base(), slug="pts", program="pts")
    result = compare_rates(candidate, [], ctx(), ON, ["dining"])
    row = result.rows[0]
    assert row.your_best is None
    assert row.candidate.cents_per_dollar == 6  # 4x at 1.5 cents
    assert row.candidate.multiplier == 4
    assert row.verdict == "better"
    assert "no card for it yet" in highlight(row, "Dining")


def test_rates_ignore_caps_already_used_and_show_the_full_rate() -> None:
    capped = card(
        rule("category", 5, category="groceries", cap_group="q"),
        base(),
        caps=(cap("q", 1500),),
        slug="capped",
    )
    result = compare_rates(capped, [], ctx(), ON, ["groceries"])
    assert result.rows[0].candidate.cents_per_dollar == 5
    assert any("cap left" in r for r in result.rows[0].candidate.reasons)


def test_choice_cards_are_valued_as_if_picked() -> None:
    chooser = card(
        rule("choice", 3, category="gas"),
        rule("choice", 3, category="dining"),
        base(),
        slug="chooser",
    )
    auto = card(
        rule("choice", 5),
        base(),
        slug="auto",
        auto_choice=frozenset({"dining", "gas"}),
    )
    picked = compare_rates(chooser, [], ctx(), ON, ["gas", "dining", "groceries"])
    rates = {r.category: r.candidate for r in picked.rows}
    assert rates["gas"].cents_per_dollar == rates["dining"].cents_per_dollar == 3
    assert "if you choose it" in rates["gas"].reasons
    assert rates["groceries"].cents_per_dollar == 1
    top = compare_rates(auto, [], ctx(), ON, ["dining"]).rows[0].candidate
    assert top.cents_per_dollar == 5
    assert "when it's your top category" in top.reasons


def test_candidate_pools_with_your_cards() -> None:
    freedom = card(
        rule("category", 3, category="dining"),
        base(),
        pooling=(PoolingRule("pts", frozenset({"sapphire"})),),
        slug="freedom",
    )
    sapphire = card(rule("category", 2, category="dining"), base(), slug="sapphire", program="pts")
    result = compare_rates(sapphire, [wallet_card(freedom, "fr")], ctx(), ON, ["dining"])
    row = result.rows[0]
    # Sapphire 2x at 1.5 = 3 vs Freedom 3x cash = 3: the same (Freedom's pooling into
    # points only counts once the Sapphire is actually held).
    assert row.candidate.cents_per_dollar == 3
    assert row.verdict == "same"


def test_rate_categories_add_named_categories_and_the_current_rotating_quarter() -> None:
    from app.domain.types import RotatingQuarter

    rotating = card(
        rule("rotating", 5),
        base(),
        slug="rot",
        rotating=(
            RotatingQuarter(2026, 4, categories=frozenset({"superstores"})),
            RotatingQuarter(2026, 1, categories=frozenset({"hotels"})),
        ),
    )
    hotels = card(rule("category", 3, category="airfare"), base(), slug="air")
    out = rate_categories(TOP, [rotating], [wallet_card(hotels, "h")], ON, spent=["gas", "x"])
    assert out == ["dining", "gas", "groceries", "airfare", "superstores", "x"]


def test_highlights_name_the_card_and_the_yearly_gain() -> None:
    flat = card(base(2), slug="flat-2")
    candidate = card(rule("category", 6, category="groceries"), base(), slug="grocer")
    lines = rate_highlights(
        candidate,
        [wallet_card(flat, "f")],
        ctx(),
        ON,
        [("groceries", D("12000")), ("gas", D(0))],
    )
    assert lines == (
        "groceries: 6¢ per $1 vs 2¢ on your Flat-2 (about +$120 a year on your spending)",
    )


def test_fit_reasons_name_your_card() -> None:
    flat = card(base(2), slug="flat-2")
    candidate = card(rule("category", 6, category="groceries"), base(), slug="grocer")
    result = fit(candidate, [wallet_card(flat, "f")], ctx(), ON, profile={"groceries": 300000})
    assert result.highlights == (
        "groceries: 6¢ per $1 vs 2¢ on your Flat-2 (about +$120 a year on your spending)",
    )
    assert result.reasons[1] == result.highlights[0]


# ---- spending basis ----

TYPICAL = {"groceries": 600_000, "dining": 400_000}


def _buy(on: date, cents: int, category: str = "groceries") -> Transaction:
    return Transaction(f"t-{on}-{category}", spend(on, str(D(cents) / 100), category))


def test_nothing_logged_uses_typical_spending() -> None:
    basis = spending_basis([], ON, TYPICAL)
    assert (basis.source, basis.logged_days) == ("typical", 0)
    assert basis.logged_weight == 0
    assert basis.profile == TYPICAL
    assert basis.uses_typical


def test_a_few_weeks_are_blended_with_typical_spending() -> None:
    # 30 days of $1,000 groceries: scaled to a year (365/30) and weighted 30/90.
    first = ON - timedelta(days=29)
    basis = spending_basis([_buy(first, 100_000)], ON, TYPICAL)
    assert basis.source == "blended"
    assert basis.logged_days == 30
    weight = D(30) / D(FULL_CONFIDENCE_DAYS)
    assert basis.logged_weight == weight
    assert basis.profile is not None
    expected = weight * D(100_000) * D(365) / D(30) + (1 - weight) * D(600_000)
    assert basis.profile["groceries"] == int(expected.quantize(D(1)))
    assert basis.profile["dining"] == int(((1 - weight) * D(400_000)).quantize(D(1)))


def test_enough_logged_spending_uses_the_transactions_and_profiles_pass_through() -> None:
    first = ON - timedelta(days=FULL_CONFIDENCE_DAYS - 1)
    basis = spending_basis([_buy(first, 5000), _buy(ON, -500)], ON, TYPICAL)
    assert (basis.source, basis.profile, basis.uses_typical) == ("transactions", None, False)
    entered = spending_basis(None, ON, TYPICAL, profile={"gas": 100})
    assert (entered.source, entered.profile) == ("profile", {"gas": 100})


def test_refunds_and_old_purchases_dont_count_as_logged_days() -> None:
    old = _buy(ON - timedelta(days=400), 5000)
    refund = _buy(ON - timedelta(days=100), -5000)
    assert spending_basis([old, refund], ON, TYPICAL).source == "typical"
