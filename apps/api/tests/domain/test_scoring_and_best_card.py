"""Unit tests for scoring.py and best_card.py."""

from __future__ import annotations

from datetime import date

import pytest

from app.domain.best_card import format_usd, rank_cards
from app.domain.scoring import score
from app.domain.types import RotatingQuarter, Transaction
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


def test_best_card_needs_positive_amount() -> None:
    with pytest.raises(ValueError, match="positive"):
        rank_cards(spend(DAY, -5), [wallet_card(FLAT)], ctx())


def test_format_usd() -> None:
    assert format_usd(150000) == "$1,500"
    assert format_usd(42050) == "$420.50"
    assert format_usd(D("12.5")) == "$0.12"
