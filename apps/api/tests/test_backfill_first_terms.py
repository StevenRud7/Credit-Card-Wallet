"""A card's first verified terms also cover spending from before the verification date."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from app.domain import types as d
from app.domain.scoring import score
from app.services.engine_loader import backfill_first_terms

VERIFIED = date(2026, 12, 12)
CHANGED = date(2027, 3, 1)


def _terms() -> d.CardTerms:
    return d.CardTerms(
        slug="c",
        name="C",
        program="cash",
        earn_rules=(
            d.EarnRule(d.EarnMatchType.BASE, Decimal(1), valid_from=VERIFIED),
            d.EarnRule(
                d.EarnMatchType.CATEGORY,
                Decimal(3),
                category="dining",
                cap_group="q",
                valid_from=VERIFIED,
                valid_to=CHANGED,
            ),
            # A later change keeps its real start date.
            d.EarnRule(d.EarnMatchType.CATEGORY, Decimal(4), category="dining", valid_from=CHANGED),
        ),
        cap_groups=(d.CapGroup("q", 50000, d.CapPeriod.QUARTER, Decimal(1), valid_from=VERIFIED),),
    )


def test_first_terms_have_no_start_date_later_ones_keep_theirs() -> None:
    terms = backfill_first_terms(_terms())
    assert [r.valid_from for r in terms.earn_rules] == [date.min, date.min, CHANGED]
    assert terms.earn_rules[1].valid_to == CHANGED
    assert terms.cap_groups[0].valid_from == date.min
    assert backfill_first_terms(d.CardTerms("x", "X", "cash", ())) == d.CardTerms(
        "x", "X", "cash", ()
    )


def test_spending_before_verification_earns() -> None:
    wallet = [d.WalletCard("w", backfill_first_terms(_terms()), opened_on=date(2024, 1, 1))]
    ctx = d.EngineContext(
        programs={"cash": d.Program("cash", "Cash", d.ProgramKind.CASH, Decimal(1))}
    )
    spend = d.Spend(date(2026, 11, 5), 10000, "dining")
    report = score([d.Transaction("t", spend, "w")], wallet, ctx)
    assert report.earned_cents == Decimal(300)
    # Without the backfill, nothing was in effect on Nov 5.
    raw = [d.WalletCard("w", _terms(), opened_on=date(2024, 1, 1))]
    assert score([d.Transaction("t", spend, "w")], raw, ctx).earned_cents == Decimal(0)
