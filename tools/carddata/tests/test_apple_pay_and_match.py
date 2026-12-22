"""Apple Pay-only earn rules, first-year rewards matches, and bounded changelog summaries."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

import pytest
from pydantic import ValidationError

from carddata.catalog import load_catalog, load_drafts
from carddata.models import CardFile, Earn, EarnMatch, MatchType, RewardsMatch, SignupBonus
from carddata.paths import DataPaths
from carddata.review import SUMMARY_MAX, promote
from carddata.validate import check_card

START = date(2026, 12, 12)
LATER = date(2026, 12, 22)
URL = ["https://creditcards.chase.com/cash-back-credit-cards/freedom/flex"]


def _base(rate: str, *, apple_pay_only: bool = False) -> Earn:
    return Earn(
        valid_from=START,
        match=EarnMatch(type=MatchType.BASE),
        multiplier=Decimal(rate),
        apple_pay_only=apple_pay_only,
    )


def test_a_bonus_needs_a_reward_or_a_rewards_match() -> None:
    with pytest.raises(ValidationError, match="reward, a rewards_match, or both"):
        SignupBonus(valid_from=START, min_spend_cents=0, window_days=365)
    match_only = SignupBonus(
        valid_from=START,
        rewards_match=RewardsMatch(multiplier=Decimal(1)),
        min_spend_cents=0,
        window_days=365,
    )
    assert match_only.rewards_match is not None
    assert match_only.rewards_match.days == 365  # Discover's first 365 days by default
    with pytest.raises(ValidationError):
        RewardsMatch(multiplier=Decimal(0))


def test_an_apple_pay_rate_can_sit_beside_the_plain_base_rate(imported: DataPaths) -> None:
    catalog = load_catalog(imported)
    _, draft = load_drafts(imported)["chase-freedom-flex"]
    slugs = {draft.slug}

    def overlaps(card: CardFile) -> list[str]:
        errors, _ = check_card(card, catalog, slugs, strict=True)
        return [e for e in errors if "overlapping effective dates for earn rule" in e]

    apple = draft.model_copy(update={"earn": [_base("1"), _base("2", apple_pay_only=True)]})
    assert overlaps(apple) == []
    twice = draft.model_copy(update={"earn": [_base("1"), _base("2")]})
    assert overlaps(twice)


def test_reverifying_a_bonus_logs_only_what_changed_within_the_column(
    imported: DataPaths,
) -> None:
    catalog = load_catalog(imported)
    _, draft = load_drafts(imported)["chase-freedom-flex"]
    first = promote(draft, None, catalog, URL, START).card
    old = first.signup_bonuses[0]
    new = old.model_copy(
        update={
            "rewards_match": RewardsMatch(multiplier=Decimal(1)),
            "eligibility_notes": "A long note. " * 40,
        }
    )
    later = promote(first.model_copy(update={"signup_bonuses": [new]}), first, catalog, URL, LATER)

    bonuses = later.card.signup_bonuses
    assert [(b.valid_from, b.valid_to) for b in bonuses] == [
        (old.valid_from, LATER),
        (LATER, None),
    ]
    (entry,) = [e for e in later.changelog if e.summary.startswith("sign-up bonus changed")]
    assert len(entry.summary) <= SUMMARY_MAX
    assert "1x rewards match for 365 days" in entry.summary
    # The long note is named, not copied; the short match shows old -> new.
    assert "eligibility_notes" in entry.summary
    assert "A long note" not in entry.summary
    assert "rewards_match: None -> " in entry.summary
