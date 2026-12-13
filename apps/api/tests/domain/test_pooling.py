"""Pooling across household members (PROJECT_BRIEF.md 8.4, Phase 2 decision 2)."""

from __future__ import annotations

from datetime import date

from app.domain.best_card import rank_cards
from app.domain.earn import earning_program, pooling_partners
from app.domain.scoring import score
from app.domain.types import CardTerms, PoolingRule, Transaction
from tests.domain.builders import base, card, ctx, rule, spend, wallet_card

ON = date(2026, 7, 1)
SAPPHIRE = card(rule("category", 3, category="dining"), base(), slug="sapphire", program="pts")


def freedom(household: bool = False) -> CardTerms:
    return card(
        rule("category", 3, category="dining"),
        base(),
        slug="freedom",
        pooling=(PoolingRule("pts", frozenset({"sapphire"}), household=household),),
    )


def test_none_member_ids_are_the_same_member() -> None:
    fr = wallet_card(freedom(), "fr")
    sp = wallet_card(SAPPHIRE, "sp")
    assert earning_program(fr, [fr, sp], ON) == "pts"


def test_another_members_card_does_not_pool_without_household_rule() -> None:
    fr = wallet_card(freedom(), "fr", member_id="a")
    sp = wallet_card(SAPPHIRE, "sp", member_id="b")
    assert earning_program(fr, [fr, sp], ON) == "cash"
    assert pooling_partners(fr, fr.card.pooling[0], [fr, sp], ON) == []


def test_household_rule_pools_with_another_members_card() -> None:
    fr = wallet_card(freedom(household=True), "fr", member_id="a")
    sp = wallet_card(SAPPHIRE, "sp", member_id="b")
    assert earning_program(fr, [fr, sp], ON) == "pts"
    assert pooling_partners(fr, fr.card.pooling[0], [fr, sp], ON) == [sp]


def test_household_rule_still_needs_an_open_card() -> None:
    fr = wallet_card(freedom(household=True), "fr", member_id="a")
    sp = wallet_card(SAPPHIRE, "sp", member_id="b", closed_on=ON)
    assert earning_program(fr, [fr, sp], ON) == "cash"


def test_same_member_with_ids_pools() -> None:
    fr = wallet_card(freedom(), "fr", member_id="a")
    sp = wallet_card(SAPPHIRE, "sp", member_id="a")
    assert earning_program(fr, [fr, sp], ON) == "pts"


def test_score_and_rank_use_household_cards_only_for_pooling() -> None:
    fr = wallet_card(freedom(household=True), "fr", member_id="a")
    partner = wallet_card(SAPPHIRE, "sp", member_id="b")
    txn = Transaction("t", spend(ON, 100, "dining"), "fr")
    report = score([txn], [fr], ctx(), household=[partner])
    # 300 points x 1.5c (pooled) = 450; the partner's card is never "best".
    assert report.transactions[0].earned_cents == 450
    assert report.transactions[0].best_user_card_id == "fr"
    ranking = rank_cards(spend(ON, 100, "dining"), [fr], ctx(), household=[partner])
    assert [r.user_card_id for r in ranking] == ["fr"]
    assert ranking[0].value_cents == 450
