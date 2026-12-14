"""Household pooling notes (services/household.pooling_notes): pure, no database."""

from __future__ import annotations

from datetime import date
from uuid import uuid4

from app.domain.types import CardTerms, PoolingRule
from app.services.household import pooling_notes
from tests.domain.builders import base, card, ctx, wallet_card

ON = date(2026, 12, 14)
P1, P2 = str(uuid4()), str(uuid4())
NAMES = {P1: "Alex", P2: "Sam"}


def _freedom(household: bool) -> CardTerms:
    return card(
        base(1),
        slug="freedom",
        pooling=(PoolingRule("pts", frozenset({"sapphire"}), household=household),),
    )


def test_shared_pooling_through_another_member() -> None:
    sapphire = card(base(1), slug="sapphire", program="pts")
    wallet = [
        wallet_card(_freedom(True), "F", member_id=P1),
        wallet_card(sapphire, "S", member_id=P2),
    ]
    notes = pooling_notes(wallet, ctx(), NAMES, ON)
    assert len(notes) == 1
    assert notes[0].shared
    assert notes[0].text == "Freedom points pool into Points through Sam's Sapphire."


def test_not_shared_when_the_issuer_does_not_allow_it() -> None:
    sapphire = card(base(1), slug="sapphire", program="pts")
    wallet = [
        wallet_card(_freedom(False), "F", member_id=P1),
        wallet_card(sapphire, "S", member_id=P2),
    ]
    notes = pooling_notes(wallet, ctx(), NAMES, ON)
    assert not notes[0].shared
    assert "doesn't allow Points sharing" in notes[0].text


def test_no_note_when_the_member_has_their_own_partner_card() -> None:
    sapphire = card(base(1), slug="sapphire", program="pts")
    wallet = [
        wallet_card(_freedom(True), "F", member_id=P1),
        wallet_card(sapphire, "S1", member_id=P1),
        wallet_card(sapphire, "S2", member_id=P2),
    ]
    assert pooling_notes(wallet, ctx(), NAMES, ON) == []
