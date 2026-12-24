"""Rate comparison: a candidate card's earning rates against the member's best card, per
category, independent of spending (the "general reward" side of fit, PROJECT_BRIEF.md
8.10).

Every category is valued per $1 (cents per dollar) on a nominal `DEFAULT_QUERY_CENTS`
purchase on `on`, with `rank_cards` semantics and an empty cap ledger, so rates are the
full rates (no cap used up yet):
- the candidate is a steady-state hypothetical card (`simulate.hypothetical_card`) held by
  the member, so it pools with their cards (a Sapphire makes Freedom points Ultimate
  Rewards and vice versa). A choice card is valued as if the category were its pick (a
  user-picked card "if you choose it", an automatic one "when it's your top category");
- your best: the best of the member's open cards as they are today (their own rotating
  activations and choice picks). Household cards only unlock pooling.

Verdict per category: `better` when the candidate beats your best by more than
`coverage.OVERLAP_TOLERANCE` per $1, `worse` when it trails by more, `same` otherwise.
With no open cards, any rate above zero is better. Rate overlap = the share of categories
where the candidate is not better (rounded to 0.01; 100 with no categories).

Rows are ordered by the member's spending in the category (most first, when given), then
by the candidate's edge (largest first), then the order given.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, replace
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal

from app.domain.best_card import DEFAULT_QUERY_CENTS, CardRanking, format_usd, rank_cards
from app.domain.coverage import OVERLAP_TOLERANCE
from app.domain.earn import CapLedger, category_lineage
from app.domain.periods import add_months
from app.domain.simulate import hypothetical_card
from app.domain.types import (
    CardTerms,
    ChoiceSelection,
    EarnMatchType,
    EngineContext,
    Spend,
    WalletCard,
)

HUNDRED = Decimal(100)
CENT = Decimal("0.01")

Verdict = Literal["better", "same", "worse"]
RateKind = Literal["base", "category", "merchant", "portal", "rotating", "choice"]


@dataclass(frozen=True, slots=True)
class Rate:
    # None for the candidate.
    user_card_id: str | None
    card_name: str
    program: str
    cents_per_dollar: Decimal
    multiplier: Decimal
    # The kind of rule that sets the rate ("base": the card's everywhere rate).
    kind: RateKind
    reasons: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class CategoryRate:
    category: str
    spend_cents: int
    candidate: Rate
    your_best: Rate | None
    # Candidate minus your best, per $1 (the candidate's own rate with no cards).
    edge_cents_per_dollar: Decimal
    verdict: Verdict


@dataclass(frozen=True, slots=True)
class RateComparison:
    slug: str
    rows: tuple[CategoryRate, ...]

    @property
    def better(self) -> int:
        return sum(1 for r in self.rows if r.verdict == "better")

    @property
    def same(self) -> int:
        return sum(1 for r in self.rows if r.verdict == "same")

    @property
    def worse(self) -> int:
        return sum(1 for r in self.rows if r.verdict == "worse")

    @property
    def overlap_pct(self) -> Decimal:
        if not self.rows:
            return HUNDRED
        part = Decimal(len(self.rows) - self.better) * HUNDRED / Decimal(len(self.rows))
        return part.quantize(CENT, rounding=ROUND_HALF_UP)


def _kind(ranking: CardRanking) -> RateKind:
    rule = ranking.result.top_rule
    return "base" if rule is None else rule.match_type.value


def _rate(ranking: CardRanking, user_card_id: str | None, extra: tuple[str, ...] = ()) -> Rate:
    return Rate(
        user_card_id=user_card_id,
        card_name=ranking.card_name,
        program=ranking.program,
        cents_per_dollar=ranking.cents_per_dollar,
        multiplier=ranking.effective_multiplier,
        kind=_kind(ranking),
        reasons=ranking.reasons + extra,
    )


def choice_pick(terms: CardTerms, category: str, ctx: EngineContext) -> str | None:
    """The choice option that covers `category` (it or an ancestor), if the card has one."""
    lineage = category_lineage(category, ctx)
    options = {
        r.category
        for r in terms.earn_rules
        if r.match_type is EarnMatchType.CHOICE and r.category is not None
    } | set(terms.auto_choice)
    covering = sorted(options & lineage)
    return covering[0] if covering else None


def verdict(edge: Decimal) -> Verdict:
    if edge > OVERLAP_TOLERANCE:
        return "better"
    if edge < -OVERLAP_TOLERANCE:
        return "worse"
    return "same"


def compare_rates(
    candidate: CardTerms,
    wallet: Sequence[WalletCard],
    ctx: EngineContext,
    on: date,
    categories: Sequence[str],
    *,
    spend: Mapping[str, int] | None = None,
    household: Sequence[WalletCard] = (),
    member_id: str | None = None,
) -> RateComparison:
    """`candidate`'s rates against the best of `wallet` in each of `categories` (module
    docstring). `spend` (category -> cents) only orders the rows and is echoed back."""
    spend = spend or {}
    # The fit analysis period's start (fit.analysis_period; not imported: fit uses this).
    start = add_months(on + timedelta(days=1), -12)
    base_card = hypothetical_card(
        candidate, f"candidate-{candidate.slug}", start, (), ctx, member_id=member_id
    )
    pool = [*wallet, *household]
    order = {c: i for i, c in enumerate(dict.fromkeys(categories))}
    rows: list[CategoryRate] = []
    for category in order:
        purchase = Spend(occurred_on=on, amount_cents=DEFAULT_QUERY_CENTS, category=category)
        card = base_card
        note: tuple[str, ...] = ()
        pick = choice_pick(candidate, category, ctx)
        if pick is not None:
            card = replace(base_card, choice_selections=(ChoiceSelection(pick),))
        ranked = rank_cards(purchase, [card], ctx, CapLedger(), pool)
        if not ranked:
            continue
        cand = ranked[0]
        if pick is not None and _kind(cand) == "choice":
            note = (
                ("when it's your top category",) if candidate.auto_choice else ("if you choose it",)
            )
        mine = rank_cards(purchase, wallet, ctx, CapLedger(), household)
        best = mine[0] if mine else None
        best_rate = _rate(best, best.user_card_id) if best is not None else None
        edge = cand.cents_per_dollar - (best.cents_per_dollar if best is not None else Decimal(0))
        rows.append(
            CategoryRate(
                category=category,
                spend_cents=max(spend.get(category, 0), 0),
                candidate=_rate(cand, None, note),
                your_best=best_rate,
                edge_cents_per_dollar=edge,
                verdict=verdict(edge) if best is not None else ("better" if edge > 0 else "same"),
            )
        )
    rows.sort(key=lambda r: (-r.spend_cents, -r.edge_cents_per_dollar, order[r.category]))
    return RateComparison(candidate.slug, tuple(rows))


def rate_categories(
    top_level: Sequence[str],
    candidates: Sequence[CardTerms],
    wallet: Sequence[WalletCard],
    on: date,
    spent: Sequence[str] = (),
) -> list[str]:
    """Categories worth comparing: every top-level category, each category a candidate or
    wallet card has its own rate for (category and choice rules, and the rotating quarter
    covering `on`), and each category the member spent in. In that order, no duplicates."""
    quarter = (on.month - 1) // 3 + 1
    named: list[str] = []
    for terms in [*candidates, *(w.card for w in wallet)]:
        for r in terms.earn_rules:
            if r.category is not None and r.match_type in (
                EarnMatchType.CATEGORY,
                EarnMatchType.ROTATING,
                EarnMatchType.CHOICE,
            ):
                named.append(r.category)
        named.extend(sorted(terms.auto_choice))
        for q in terms.rotating:
            if (q.year, q.quarter) == (on.year, quarter):
                named.extend(q.categories)
    return list(dict.fromkeys([*top_level, *sorted(set(named)), *spent]))


def cents_per_dollar(value: Decimal) -> str:
    """'6¢', '1.5¢', '0.75¢' (as coverage reasons)."""
    q = value.quantize(CENT, rounding=ROUND_HALF_UP)
    return format(q.normalize(), "f") + "¢"


def _usd(cents: Decimal) -> str:
    return format_usd(cents.quantize(Decimal(1), rounding=ROUND_HALF_UP))


def highlight(row: CategoryRate, name: str, gain_cents: Decimal | None = None) -> str:
    """One plain line naming the member's card, e.g. "Groceries: 6¢ per $1 vs 3¢ on your
    Blue Cash Everyday (about +$84 a year on your spending)"."""
    cand = cents_per_dollar(row.candidate.cents_per_dollar)
    if row.your_best is None:
        line = f"{name}: {cand} per $1 (you have no card for it yet)"
    elif row.verdict == "same":
        line = f"{name}: {cand} per $1, the same as your {row.your_best.card_name}"
    else:
        line = (
            f"{name}: {cand} per $1 vs {cents_per_dollar(row.your_best.cents_per_dollar)} "
            f"on your {row.your_best.card_name}"
        )
    note = [
        n for n in row.candidate.reasons if n in ("if you choose it", "when it's your top category")
    ]
    if note:
        line += f" {note[0]}"
    if gain_cents is not None and gain_cents > 0:
        line += f" (about +{_usd(gain_cents)} a year on your spending)"
    return line


def rate_highlights(
    candidate: CardTerms,
    wallet: Sequence[WalletCard],
    ctx: EngineContext,
    on: date,
    gains: Sequence[tuple[str, Decimal]],
    *,
    household: Sequence[WalletCard] = (),
    member_id: str | None = None,
    limit: int = 3,
) -> tuple[str, ...]:
    """Lines for the categories that gain most (category, yearly gain; largest first), each
    comparing the candidate's rate with the member's best card there."""
    top = [(c, g) for c, g in gains if g > 0][:limit]
    if not top:
        return ()
    comparison = compare_rates(
        candidate,
        wallet,
        ctx,
        on,
        [c for c, _ in top],
        household=household,
        member_id=member_id,
    )
    by_category = {r.category: r for r in comparison.rows}
    lines: list[str] = []
    for category, gain in top:
        row = by_category.get(category)
        name = ctx.name(category)
        if row is None or row.verdict != "better":
            # The gain comes from cap room, pooling or a merchant rule, not the headline rate.
            lines.append(f"{name}: about +{_usd(gain)} a year on your spending")
        else:
            lines.append(highlight(row, name, gain))
    return tuple(lines)
