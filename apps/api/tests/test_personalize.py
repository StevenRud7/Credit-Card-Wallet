"""A user's own card edits applied to the card's terms (pure)."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from app.domain import types as d
from app.domain.scoring import score
from app.services.engine_loader import CardEdits, personalize

CASH = d.EngineContext(programs={"cash": d.Program("cash", "Cash", d.ProgramKind.CASH, Decimal(1))})


def _terms() -> d.CardTerms:
    return d.CardTerms(
        slug="c",
        name="C",
        program="cash",
        earn_rules=(
            d.EarnRule(d.EarnMatchType.BASE, Decimal(1), rule_id="base"),
            d.EarnRule(d.EarnMatchType.CATEGORY, Decimal(3), category="dining", rule_id="dine"),
        ),
        rotating=(d.RotatingQuarter(2026, 4, frozenset({"dining"})),),
    )


def _earned(terms: d.CardTerms, category: str, cents: int = 10000, **wallet: object) -> Decimal:
    card = d.WalletCard("w", terms, opened_on=date(2020, 1, 1), **wallet)  # type: ignore[arg-type]
    spend = d.Spend(date(2026, 11, 2), cents, category)
    return score([d.Transaction("t", spend, "w")], [card], CASH).earned_cents


def test_no_edits_is_the_catalog() -> None:
    assert personalize(_terms(), CardEdits()) == _terms()


def test_hide_add_and_cap() -> None:
    edits = CardEdits(
        hidden_rule_ids=frozenset({"dine"}),
        rules=(
            d.EarnRule(
                d.EarnMatchType.CATEGORY,
                Decimal(4),
                category="groceries",
                cap_group="user-1",
                user_defined=True,
            ),
        ),
        caps=(d.CapGroup("user-1", 10000, d.CapPeriod.MONTH, Decimal(1)),),
    )
    terms = personalize(_terms(), edits)
    assert [r.rule_id for r in terms.earn_rules] == ["base", None]
    assert _earned(terms, "dining") == Decimal(100)  # hidden 3x -> base
    assert _earned(terms, "groceries", 20000) == Decimal(500)  # $100 at 4x + $100 at 1x


def test_your_quarter_replaces_the_catalog_one_and_adds_a_rotating_rule() -> None:
    quarter = d.RotatingQuarter(
        2026,
        4,
        frozenset({"gas"}),
        multiplier=Decimal(5),
        requires_activation=True,
        user_defined=True,
    )
    terms = personalize(_terms(), CardEdits(quarters=(quarter,)))
    assert [(q.categories, q.user_defined) for q in terms.rotating] == [(frozenset({"gas"}), True)]
    rotating = [r for r in terms.earn_rules if r.match_type is d.EarnMatchType.ROTATING]
    assert len(rotating) == 1
    assert rotating[0].user_defined
    assert _earned(terms, "gas") == Decimal(100)  # not activated yet
    assert _earned(terms, "gas", activations=frozenset({(2026, 4)})) == Decimal(500)
    assert _earned(terms, "dining") == Decimal(300)  # the catalog quarter is replaced


def test_reasons_say_your_edit() -> None:
    from app.domain.best_card import rank_cards

    edits = CardEdits(
        rules=(d.EarnRule(d.EarnMatchType.CATEGORY, Decimal(2), category="gas", user_defined=True),)
    )
    card = d.WalletCard("w", personalize(_terms(), edits), opened_on=date(2020, 1, 1))
    top = rank_cards(d.Spend(date(2026, 11, 2), 10000, "gas"), [card], CASH)[0]
    assert top.reasons[0] == "2x on gas (your edit)"
