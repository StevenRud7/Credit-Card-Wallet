"""Ecosystem view (ecosystem.py)."""

from __future__ import annotations

from datetime import date

from app.domain.ecosystem import ecosystem
from app.domain.types import PoolingRule
from tests.domain.builders import base, card, ctx, rule, wallet_card

AS_OF = date(2026, 12, 31)
FREEDOM = card(
    rule("category", 3, category="dining"),
    base(),
    pooling=(PoolingRule("pts", frozenset({"sap"})),),
    slug="freedom",
)
SAPPHIRE = card(base(), slug="sap", program="pts")


def test_pooling_in_effect_and_its_value() -> None:
    wallet = [wallet_card(FREEDOM, "fr"), wallet_card(SAPPHIRE, "s")]
    result = ecosystem(wallet, ctx(), AS_OF, profile={"dining": 100000})
    assert [(p.program, p.user_card_ids) for p in result.programs] == [("pts", ("fr", "s"))]
    (link,) = result.links
    assert (link.user_card_id, link.into_program, link.via_user_card_ids) == ("fr", "pts", ("s",))
    assert not link.household
    # Dining 3,000 points at 1.5c pooled vs 1c: +1500.
    assert result.pooling_value_cents == 1500
    assert result.opportunities == ()


def test_closed_partner_turns_a_link_into_an_opportunity() -> None:
    wallet = [
        wallet_card(FREEDOM, "fr"),
        wallet_card(SAPPHIRE, "s", closed_on=date(2026, 6, 1)),
    ]
    result = ecosystem(wallet, ctx(), AS_OF, profile={"dining": 120000})
    assert result.links == ()
    (opp,) = result.opportunities
    assert opp.needs_any == ("sap",)
    assert not opp.household_ok
    # Profile purchases land on the 1st of Jan-Dec 2026. The Sapphire is open until
    # June 1, so Jan-May (5 x 300 points) already pool; the rest (7 x 300) would gain
    # 0.5c each: 1050.
    assert opp.extra_cents == 1050
    assert result.pooling_value_cents == 750  # 5 months x 300 x 0.5c
    # Closed cards are not listed among the programs.
    assert [p.user_card_ids for p in result.programs] == [("fr",)]
