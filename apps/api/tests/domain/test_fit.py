"""Fit analysis and what-if (fit.py), with properties and the speed benchmark."""

from __future__ import annotations

import time
from datetime import date
from decimal import Decimal

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from app.domain.fit import analysis_period, fit, profile_transactions, what_if
from app.domain.types import Fee, PoolingRule, SignupBonus, Transaction, WalletCard
from tests.domain import typical_wallet as tw
from tests.domain.builders import base, cap, card, ctx, rule, spend, wallet_card
from tests.domain.test_properties import TERMS, scenarios

D = Decimal
AS_OF = date(2026, 12, 31)


def test_analysis_period_is_12_months_inclusive() -> None:
    assert analysis_period(date(2026, 12, 13)) == (date(2025, 12, 14), date(2026, 12, 13))
    assert analysis_period(date(2026, 12, 31)) == (date(2026, 1, 1), date(2026, 12, 31))


def test_profile_spreads_each_category_over_12_months_exactly() -> None:
    txns = profile_transactions({"dining": 1205, "gas": 0}, date(2026, 12, 13))
    assert len(txns) == 12  # nothing for $0
    assert [t.spend.occurred_on for t in txns][:2] == [date(2026, 1, 1), date(2026, 2, 1)]
    amounts = [t.spend.amount_cents for t in txns]
    assert sum(amounts) == 1205
    assert amounts[:5] == [101] * 5
    assert amounts[5:] == [100] * 7
    assert all(t.user_card_id is None for t in txns)
    with pytest.raises(ValueError, match="negative"):
        profile_transactions({"dining": -1}, AS_OF)


def test_transactions_outside_the_period_are_ignored() -> None:
    wallet = [wallet_card(card(base(2), slug="flat"), "f")]
    txns = [
        Transaction("old", spend(date(2025, 12, 31), 100), "f"),
        Transaction("in", spend(date(2026, 6, 1), 100), "f"),
        Transaction("future", spend(date(2027, 1, 1), 100), "f"),
    ]
    result = what_if(wallet, ctx(), AS_OF, transactions=txns)
    assert result.before.rewards_cents == 200


def test_input_validation() -> None:
    wallet = [wallet_card(card(base(2), slug="flat"), "f")]
    with pytest.raises(ValueError, match="either transactions or a spending profile"):
        what_if(wallet, ctx(), AS_OF)
    with pytest.raises(ValueError, match="either transactions or a spending profile"):
        what_if(wallet, ctx(), AS_OF, transactions=[], profile={})
    with pytest.raises(ValueError, match="not in the wallet: x"):
        what_if(wallet, ctx(), AS_OF, transactions=[], removed=["x"])
    with pytest.raises(ValueError, match="usage_pct"):
        what_if(wallet, ctx(), AS_OF, transactions=[], usage_pct=D(-1))


def test_removing_a_card_with_transactions() -> None:
    dining = card(rule("category", 3, category="dining"), base(), slug="dine")
    flat = card(base(2), slug="flat", fees=(Fee(5000),))
    wallet = [wallet_card(dining, "d"), wallet_card(flat, "f")]
    txns = [
        Transaction("a", spend(date(2026, 3, 1), 100, "dining"), "d"),
        Transaction("b", spend(date(2026, 3, 2), 100, "gas"), "f"),
    ]
    result = what_if(wallet, ctx(), AS_OF, transactions=txns, removed=["f"])
    # Before: 300 + 200; after: 300 + 100 (gas falls back to 1x).
    assert (result.before.rewards_cents, result.after.rewards_cents) == (D(500), D(400))
    assert (result.before.fees_cents, result.after.fees_cents) == (5000, 0)
    assert result.net_delta_cents == 4900  # -100 rewards, +5000 fee saved
    assert [c.category for c in result.lost_categories] == ["gas"]
    assert result.overlap_pct == 100  # nothing added


def test_fit_household_pooling_unlock_and_member_default() -> None:
    freedom = card(
        rule("category", 3, category="dining"),
        base(),
        pooling=(PoolingRule("pts", frozenset({"sapphire"}), household=True),),
        slug="freedom",
    )
    sapphire = card(base(), slug="sapphire", program="pts", fees=(Fee(9500),))
    wallet = [wallet_card(freedom, "fr", member_id="a")]
    profile = {"dining": 100000}
    result = fit(sapphire, wallet, ctx(), AS_OF, profile=profile)
    # The Sapphire joins member "a": dining 3,000 points on the Freedom gain 0.5c each.
    assert result.marginal_rewards_cents == 1500
    assert [(p.user_card_id, p.to_program, p.extra_cents) for p in result.pooling_unlocks] == [
        ("fr", "pts", D(1500))
    ]
    assert result.new_programs == ("pts",)
    assert result.overlap_pct == 100
    assert result.steady_state_net_cents == -8000
    assert "Makes your Freedom points Points: $15 a year more" in result.reasons


def test_fit_bonus_in_pooled_program_and_unreachable_bonus() -> None:
    flat = card(base(2), slug="flat")
    freedom = card(
        base(),
        signup_bonuses=(SignupBonus(1_000_000, 90, points=20000, program="cash"),),
        pooling=(PoolingRule("pts", frozenset({"sap"})),),
        slug="freedom",
    )
    sap = card(base(), slug="sap", program="pts")
    wallet = [wallet_card(flat, "f"), wallet_card(sap, "s")]
    result = fit(freedom, wallet, ctx(), AS_OF, profile={"dining": 120000})
    assert result.signup_bonus_cents == 30000  # 20,000 points pooled into pts at 1.5c
    assert result.signup_bonus_reachable is False
    assert any("more than you usually spend" in r for r in result.reasons)


def test_fit_values_a_first_year_rewards_match() -> None:
    # Dining $1,200 a year moves from a 1x card to the candidate's 2x: the candidate earns
    # $24 a year, so a 1:1 first-year match is worth $24 (and $200 more with a fixed bonus).
    flat = card(base(), slug="flat")
    match_only = SignupBonus(0, 365, match_multiplier=D(1), match_days=365)
    with_cash = SignupBonus(50000, 90, cents=20000, match_multiplier=D(1), match_days=365)
    for bonus, expected in ((match_only, 2400), (with_cash, 22400)):
        chrome = card(
            rule("category", 2, category="dining"), base(), signup_bonuses=(bonus,), slug="chrome"
        )
        result = fit(chrome, [wallet_card(flat, "f")], ctx(), AS_OF, profile={"dining": 120000})
        assert result.marginal_rewards_cents == 1200
        assert result.signup_bonus_cents == expected
        assert any(
            "Rewards match worth about $24: the first 365 days of this card's rewards matched "
            "dollar for dollar" in r
            for r in result.reasons
        )
        assert any("Sign-up bonus worth" in r for r in result.reasons) == (bonus is with_cash)


def test_signup_bonus_needs_a_reward_or_a_match() -> None:
    with pytest.raises(ValueError, match="points, cents or a rewards match"):
        SignupBonus(0, 365)
    with pytest.raises(ValueError, match="both a multiplier and a period"):
        SignupBonus(0, 365, match_multiplier=D(1))
    with pytest.raises(ValueError, match="positive multiplier and period"):
        SignupBonus(0, 365, match_multiplier=D(0), match_days=365)


def test_cap_limits_the_gain() -> None:
    capped = card(
        rule("category", 6, category="groceries", cap_group="g"),
        base(),
        caps=(cap("g", 1000, "calendar_year"),),
        slug="capped",
    )
    uncapped = card(rule("category", 6, category="groceries"), base(), slug="uncapped")
    wallet = [wallet_card(card(base(2), slug="flat"), "f")]
    profile = {"groceries": 1200000}
    small = fit(capped, wallet, ctx(), AS_OF, profile=profile)
    big = fit(uncapped, wallet, ctx(), AS_OF, profile=profile)
    # $1,000 of the $12,000 at 4c more vs all of it.
    assert small.marginal_rewards_cents == 4000
    assert big.marginal_rewards_cents == 48000


@settings(max_examples=60, deadline=None)
@given(scenarios())
def test_empty_change_is_zero_delta(case: tuple[list[WalletCard], list[Transaction]]) -> None:
    wallet, txns = case
    result = what_if(wallet, ctx(), AS_OF, transactions=txns)
    assert result.rewards_delta_cents == 0
    assert result.fees_delta_cents == 0
    assert result.net_delta_cents == 0
    assert result.overlap_pct == 100
    assert not (result.new_categories)
    assert not (result.lost_categories)
    assert not (result.pooling_changes)


@settings(max_examples=60, deadline=None)
@given(scenarios(), st.sampled_from(range(len(TERMS))), st.integers(0, 100))
def test_fit_properties(
    case: tuple[list[WalletCard], list[Transaction]], index: int, usage: int
) -> None:
    wallet = case[0]
    txns = [t for t in case[1] if t.spend.amount_cents > 0]
    result = fit(TERMS[index], wallet, ctx(), AS_OF, transactions=txns, usage_pct=D(usage))
    assert 0 <= result.overlap_pct <= 100
    assert result.marginal_rewards_cents >= 0
    assert result.steady_state_net_cents >= -result.annual_fee_cents
    # Category gains add up to the rewards change.
    w = result.what_if
    gains = sum((c.gain_cents for c in (*w.new_categories, *w.lost_categories)), D(0))
    assert gains == w.rewards_delta_cents


@settings(max_examples=40, deadline=None)
@given(scenarios(), st.data())
def test_removing_a_card_never_raises_rewards_or_fees(
    case: tuple[list[WalletCard], list[Transaction]], data: st.DataObject
) -> None:
    wallet = case[0]
    txns = [t for t in case[1] if t.spend.amount_cents > 0]
    victim = data.draw(st.sampled_from(wallet))
    removed = what_if(wallet, ctx(), AS_OF, transactions=txns, removed=[victim.id])
    assert removed.rewards_delta_cents <= 0
    assert removed.after.fees_cents <= removed.before.fees_cents
    assert removed.overlap_pct == 100


def test_what_if_benchmark_typical_wallet() -> None:
    """A typical wallet (6 cards, ~1,500 transactions a year): one card added and one
    removed. Target < 200 ms locally; the assert is generous to keep CI stable."""
    wallet, txns, c = tw.wallet(), tw.transactions(), tw.context()
    assert len(wallet) == 6
    assert 1400 <= len(txns) <= 1600
    candidate = card(
        rule("category", 3, category="groceries"), rule("category", 3, category="gas"), base()
    )
    best = float("inf")
    for _ in range(3):
        start = time.perf_counter()
        result = what_if(wallet, c, tw.AS_OF, transactions=txns, added=[candidate], removed=["w4"])
        best = min(best, time.perf_counter() - start)
    print(f"\nwhat-if on {len(wallet)} cards / {len(txns)} transactions: {best * 1000:.0f} ms")
    assert result.after.rewards_cents > 0
    assert best < 1.0


def test_a_recently_opened_card_counts_for_the_whole_year() -> None:
    # Regression: the wallet's only card was opened in July, so before the fix Jan-Jun
    # purchases had no card of yours and an equal 2% candidate "won" half the spending.
    flat = card(base(2), slug="flat")
    same = card(base(2), slug="same")
    wallet = [wallet_card(flat, "f", opened=date(2026, 7, 7))]
    result = fit(same, wallet, ctx(), AS_OF, profile={"groceries": 1_200_00})
    assert result.marginal_rewards_cents == 0
    assert result.overlap_pct == 100
    better = card(rule("category", 3, category="groceries"), base(), slug="better")
    gain = fit(better, wallet, ctx(), AS_OF, profile={"groceries": 1_200_00})
    assert gain.marginal_rewards_cents == 1_200  # 1% more on $1,200, all year


def test_cards_closed_by_as_of_are_left_out() -> None:
    flat = card(base(2), slug="flat")
    closed = card(base(5), slug="closed")
    wallet = [
        wallet_card(flat, "f"),
        wallet_card(closed, "c", closed_on=date(2026, 6, 1)),
    ]
    result = what_if(wallet, ctx(), AS_OF, profile={"groceries": 1_200_00})
    assert result.before.rewards_cents == 2_400  # the closed 5% card earns nothing
