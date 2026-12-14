"""Unit tests for scoring.py and best_card.py."""

from __future__ import annotations

from datetime import date

import pytest

from app.domain.best_card import format_usd, rank_cards
from app.domain.scoring import score
from app.domain.types import Exclusion, RotatingQuarter, Transaction
from tests.domain.builders import D, base, cap, card, ctx, rule, spend, wallet_card

DAY = date(2026, 5, 15)

DINING = card(rule("category", 4, category="dining"), base(), slug="dining")
FLAT = card(base(2), slug="flat")


def test_score_earned_optimal_missed() -> None:
    d, f = wallet_card(DINING, "d"), wallet_card(FLAT, "f")
    txns = [
        Transaction("1", spend(DAY, 100, "dining"), "f"),  # flat 2x, dining card 4x
        Transaction("2", spend(DAY, 100, "gas"), "f"),  # flat is best
        Transaction("3", spend(DAY, 100, "gas"), None),  # unknown card
    ]
    report = score(txns, [d, f], ctx())
    by_id = {s.transaction_id: s for s in report.transactions}
    assert (by_id["1"].earned_cents, by_id["1"].optimal_cents, by_id["1"].missed_cents) == (
        D(200),
        D(400),
        D(200),
    )
    assert by_id["1"].best_user_card_id == "d"
    assert by_id["2"].missed_cents == 0
    assert (by_id["3"].earned_cents, by_id["3"].optimal_cents) == (D(0), D(200))
    assert report.missed_cents == D(200 + 200)


def test_closed_and_not_yet_open_cards_are_not_optimal() -> None:
    d = wallet_card(DINING, "d", opened=date(2026, 6, 1))
    f = wallet_card(FLAT, "f")
    report = score([Transaction("1", spend(DAY, 100, "dining"), "f")], [d, f], ctx())
    assert report.transactions[0].missed_cents == 0


def test_optimal_respects_caps_used_so_far() -> None:
    capped = card(
        rule("category", 5, category="groceries", cap_group="m"),
        base(),
        caps=(cap("m", 100, "month"),),
        slug="capped",
    )
    c, f = wallet_card(capped, "c"), wallet_card(FLAT, "f")
    txns = [
        Transaction("1", spend(DAY, 100), "c"),  # fills the cap
        Transaction(
            "2", spend(DAY.replace(day=16), 100), "f"
        ),  # capped card would only earn 1x now
    ]
    report = score(txns, [c, f], ctx())
    assert report.transactions[1].missed_cents == 0
    assert report.transactions[1].best_user_card_id == "f"


def test_best_card_ranking_and_reasons() -> None:
    rotating = card(
        rule("rotating", 5, cap_group="q", requires_activation=True),
        base(),
        caps=(cap("q", 1500),),
        rotating=(RotatingQuarter(2026, 2, categories=frozenset({"groceries"})),),
        slug="flex",
    )
    flex = wallet_card(rotating, "flex", activations=frozenset({(2026, 2)}))
    flat = wallet_card(FLAT, "flat")
    history = [Transaction("1", spend(DAY, "1080"), "flex")]
    ledger = score(history, [flex, flat], ctx()).ledger
    ranking = rank_cards(spend(DAY, 100), [flex, flat], ctx(), ledger)
    assert [r.user_card_id for r in ranking] == ["flex", "flat"]
    top = ranking[0]
    assert top.cents_per_dollar == D(5)
    assert "5x rotating 2026 Q2 category" in top.reasons
    assert "activated" in top.reasons
    assert "$420 of $1,500 cap left" in top.reasons


def test_confirmed_coding_overrides_the_category_for_that_card_only() -> None:
    # Groceries 4x with a superstore exclusion; a flat 2x card.
    grocer = card(
        rule("category", 4, category="groceries"),
        base(),
        exclusions=(Exclusion(category="superstores"),),
        slug="grocer",
    )
    g, f = wallet_card(grocer, "g"), wallet_card(FLAT, "f")
    walmart = spend(DAY, 100, "superstores", merchant="walmart", merchant_category="superstores")

    plain = rank_cards(walmart, [g, f], ctx())
    assert [r.user_card_id for r in plain] == ["f", "g"]

    # Reports confirm Walmart codes as groceries on the grocer card: 4x, beating flat 2x.
    ranking = rank_cards(walmart, [g, f], ctx(), category_overrides={"g": "groceries"})
    assert [r.user_card_id for r in ranking] == ["g", "f"]
    assert ranking[0].value_cents == D(400)
    assert ranking[0].reasons[0] == "Confirmed coding with this card: on groceries"
    assert "4x on groceries" in ranking[0].reasons
    # The flat card is unaffected (no override for it).
    assert ranking[1].value_cents == D(200)
    assert not any("Confirmed" in r for r in ranking[1].reasons)


def test_confirmed_coding_lifts_a_category_exclusion_but_not_a_merchant_one() -> None:
    grocer = card(
        rule("category", 4, category="groceries"),
        base(),
        exclusions=(Exclusion(category="superstores"), Exclusion(merchant="target")),
        slug="grocer",
    )
    g = wallet_card(grocer, "g")
    # The user asks for groceries at a superstore: excluded without a confirmed coding.
    at_walmart = spend(DAY, 100, "groceries", merchant="walmart", merchant_category="superstores")
    assert rank_cards(at_walmart, [g], ctx())[0].value_cents == D(100)
    confirmed = rank_cards(at_walmart, [g], ctx(), category_overrides={"g": "groceries"})
    assert confirmed[0].value_cents == D(400)
    # A merchant exclusion still wins over a confirmed category.
    at_target = spend(DAY, 100, "superstores", merchant="target", merchant_category="superstores")
    blocked = rank_cards(at_target, [g], ctx(), category_overrides={"g": "groceries"})
    assert blocked[0].value_cents == D(100)


def test_best_card_needs_positive_amount() -> None:
    with pytest.raises(ValueError, match="positive"):
        rank_cards(spend(DAY, -5), [wallet_card(FLAT)], ctx())


def test_format_usd() -> None:
    assert format_usd(150000) == "$1,500"
    assert format_usd(42050) == "$420.50"
    assert format_usd(D("12.5")) == "$0.12"
