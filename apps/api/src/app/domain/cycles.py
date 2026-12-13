"""Billing-cycle state that depends on the card's own spending in the whole cycle.

Two kinds of terms can't be decided one purchase at a time:
- "Top eligible category each billing cycle" (Citi Custom Cash): the bonus goes to the
  eligible category the card spent the most on in the cycle.
- Spend-ratio tiers (Bilt housing): the rate on rent/mortgage depends on how much else
  the card spent in the cycle, relative to the housing payment.

We don't store statement dates, so a billing cycle is approximated as a calendar month.
`derive_cycle_state` looks at the transactions actually made on each card and returns
the wallet with `choice_selections` (automatic picks) and `cycle_spend` filled in.

Hypothetical use (what another card WOULD have earned) relies on the same state: an
automatic card only gives its bonus to the category that is already its top one (we never
assume the user would have reshuffled their spending), and a tiered rule counts the
hypothetical purchase as housing spend (see earn.ratio_multiplier).
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import replace
from datetime import date

from app.domain.periods import add_months
from app.domain.types import ChoiceSelection, EngineContext, Transaction, WalletCard


def cycle_start(on: date) -> date:
    return on.replace(day=1)


def _lineage_in_order(category: str, ctx: EngineContext) -> list[str]:
    """The category, then its parent, grandparent... (most specific first)."""
    seen: list[str] = []
    current: str | None = category
    while current is not None and current not in seen:
        seen.append(current)
        current = ctx.category_parents.get(current)
    return seen


def auto_selections(
    wallet_card: WalletCard, txns: Sequence[Transaction], ctx: EngineContext
) -> tuple[ChoiceSelection, ...]:
    """Each cycle's automatic pick: the eligible category with the most spend in `txns`."""
    eligible = wallet_card.card.auto_choice
    totals: dict[date, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    for t in txns:
        hit = next((c for c in _lineage_in_order(t.spend.category, ctx) if c in eligible), None)
        if hit is not None:
            totals[cycle_start(t.spend.occurred_on)][hit] += t.spend.amount_cents
    picks: list[ChoiceSelection] = []
    for start, by_category in sorted(totals.items()):
        # Most spend wins; ties go to the alphabetically first category (deterministic).
        category, amount = min(by_category.items(), key=lambda kv: (-kv[1], kv[0]))
        if amount > 0:
            picks.append(ChoiceSelection(category, start, add_months(start, 1)))
    return tuple(picks)


def _ratio_basis(
    wallet_card: WalletCard, txns: Sequence[Transaction], ctx: EngineContext
) -> dict[tuple[str, date], tuple[int, int]]:
    tiered = {r.category for r in wallet_card.card.earn_rules if r.ratio_tiers and r.category}
    basis: dict[tuple[str, date], tuple[int, int]] = {}
    for category in tiered:
        other: dict[date, int] = defaultdict(int)
        target: dict[date, int] = defaultdict(int)
        for t in txns:
            start = cycle_start(t.spend.occurred_on)
            if category in _lineage_in_order(t.spend.category, ctx):
                target[start] += t.spend.amount_cents
            else:
                other[start] += t.spend.amount_cents
        for start in other.keys() | target.keys():
            basis[(category, start)] = (max(0, other[start]), max(0, target[start]))
    return basis


def derive_cycle_state(
    wallet: Sequence[WalletCard], transactions: Iterable[Transaction], ctx: EngineContext
) -> list[WalletCard]:
    by_card: dict[str, list[Transaction]] = defaultdict(list)
    for t in transactions:
        if t.user_card_id is not None:
            by_card[t.user_card_id].append(t)
    out: list[WalletCard] = []
    for w in wallet:
        auto = bool(w.card.auto_choice)
        tiered = any(r.ratio_tiers for r in w.card.earn_rules)
        if not (auto or tiered):
            out.append(w)
            continue
        txns = by_card.get(w.id, [])
        out.append(
            replace(
                w,
                choice_selections=(auto_selections(w, txns, ctx) if auto else w.choice_selections),
                cycle_spend=_ratio_basis(w, txns, ctx) if tiered else w.cycle_spend,
            )
        )
    return out
