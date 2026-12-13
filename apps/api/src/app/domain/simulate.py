"""Hypothetical wallets: every purchase on its best card (fee check, fit, what-if).

Scoring (scoring.py) grades what the user DID. Planning questions ("what does this card
add beyond my other cards?", "what if I added this one?") need what a wallet WOULD earn
if every purchase went on its best card. `simulate` answers that:

- Transactions are processed in (date, id) order with ONE shared cap ledger, so caps
  fill up the way the simulated spending would fill them (cap-aware).
- Each purchase goes to the open card that earns the most for it at that moment (a
  greedy choice). Ties go to the card actually used, then to the card listed first in
  the wallet. Callers list the cards the user holds before hypothetical ones, so a new
  card has to BEAT the current cards to win a purchase.
- A refund reverses where this simulation put the last purchase with the same category
  and merchant (we don't link a refund to its purchase, and in a hypothetical wallet the
  purchase may not be on the card actually used); otherwise on the card actually used if
  it is in this wallet; otherwise on the open card that would be best for that purchase.
- Caps start empty at the first transaction given: callers pass one period (e.g. the
  last 12 months), and cap usage from before it is not carried in.

Billing-cycle state comes from the real card assignments (cycles.py). A card with no
transactions of its own (a candidate, or any card in a spending-profile simulation) is
assumed to get the user's top eligible category each cycle on an automatic top-category
card: the user would put that spending on it.
"""

from __future__ import annotations

from bisect import bisect_right
from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, replace
from datetime import date
from decimal import Decimal

from app.domain.cycles import auto_selections, derive_cycle_state
from app.domain.earn import (
    Candidate,
    CapLedger,
    EarnResult,
    candidates_for,
    category_lineage,
    earn,
    earning_program,
)
from app.domain.periods import add_months, anniversary, quarter_of
from app.domain.scoring import order
from app.domain.types import (
    CardTerms,
    ChoiceSelection,
    EarnMatchType,
    EngineContext,
    Spend,
    Transaction,
    WalletCard,
)
from app.domain.valuation import points_for, points_value_cents


@dataclass(frozen=True, slots=True)
class Routed:
    """One transaction as the simulation placed it."""

    transaction_id: str
    occurred_on: date
    amount_cents: int
    category: str
    user_card_id: str | None
    program: str | None
    points: Decimal
    value_cents: Decimal


@dataclass(frozen=True, slots=True)
class Simulation:
    routed: tuple[Routed, ...]
    # The wallet as simulated (billing-cycle state filled in).
    wallet: tuple[WalletCard, ...]
    total_cents: Decimal
    value_by_card: dict[str, Decimal]
    value_by_category: dict[str, Decimal]
    # Net purchases (refunds included) placed on each card.
    spend_by_card: dict[str, int]
    # Purchases (> 0) only: the base for overlap shares.
    purchases_cents: int
    purchases_by_card: dict[str, int]


def _cards_with_history(transactions: Sequence[Transaction]) -> set[str]:
    return {t.user_card_id for t in transactions if t.user_card_id is not None}


def prepare_wallet(
    wallet: Sequence[WalletCard], transactions: Sequence[Transaction], ctx: EngineContext
) -> list[WalletCard]:
    """Billing-cycle state for a simulation (see the module docstring)."""
    prepared = derive_cycle_state(wallet, transactions, ctx)
    used = _cards_with_history(transactions)
    out: list[WalletCard] = []
    for w in prepared:
        if w.card.auto_choice and w.id not in used:
            out.append(replace(w, choice_selections=auto_selections(w, transactions, ctx)))
        else:
            out.append(w)
    return out


def steady_open_date(terms: CardTerms, period_start: date) -> date:
    """An open date for a card the user doesn't hold: on the period start's month and day
    (cardmember years line up with the period), early enough that intro rates are over."""
    intro = max((r.intro_months or 0 for r in terms.earn_rules), default=0)
    years_back = max(1, -(-intro // 12))
    return anniversary(period_start, period_start.year - years_back)


def hypothetical_card(
    terms: CardTerms,
    card_id: str,
    period_start: date,
    transactions: Sequence[Transaction],
    ctx: EngineContext,
    *,
    member_id: str | None = None,
) -> WalletCard:
    """A card the user doesn't hold yet, as it would work in steady state.

    - Opened before the period (`steady_open_date`), so no intro rates and no first year.
    - Every rotating quarter in its calendar is activated (the user would activate).
    - A user-picked choice card picks, among its choice rules that name a category, the
      one with the most spend in `transactions` (ties: alphabetical). Choice rules
      without a category have unknown options and stay unpicked.
    """
    picks: dict[str, int] = {}
    for rule in terms.earn_rules:
        if rule.match_type is EarnMatchType.CHOICE and rule.category and not terms.auto_choice:
            picks[rule.category] = 0
    if picks:
        for t in transactions:
            lineage = category_lineage(t.spend.category, ctx)
            for category in picks:
                if category in lineage:
                    picks[category] += t.spend.amount_cents
    selections: tuple[ChoiceSelection, ...] = ()
    if picks:
        best = min(picks.items(), key=lambda kv: (-kv[1], kv[0]))[0]
        selections = (ChoiceSelection(best),)
    return WalletCard(
        id=card_id,
        card=terms,
        opened_on=steady_open_date(terms, period_start),
        activations=frozenset((q.year, q.quarter) for q in terms.rotating),
        choice_selections=selections,
        member_id=member_id,
    )


@dataclass(frozen=True, slots=True)
class _Match:
    candidates: list[Candidate]
    notes: list[str]
    # The highest rate any part of the purchase can earn on this card: no candidate's
    # rate, and no cap's after-cap floor, is higher (used to skip cards that can't win).
    top_rate: Decimal


@dataclass(frozen=True, slots=True)
class _DateKeys:
    """What in a purchase's date can change a card's rule matching (earn.candidates_for)."""

    # Dates where a rule, cap or choice selection starts/ends, or an intro rate ends.
    breakpoints: tuple[date, ...]
    by_quarter: bool  # rotating calendar: the quarter decides the categories
    by_month: bool  # spend-ratio tiers: the billing month (cycle) decides the rate
    by_amount: bool  # minimum purchase sizes and ratio tiers look at the amount

    @staticmethod
    def of(wallet_card: WalletCard) -> _DateKeys:
        card = wallet_card.card
        points: set[date] = set()
        for rule in card.earn_rules:
            points.update((rule.valid_from, rule.valid_to or date.min))
            if rule.intro_months is not None:
                points.add(add_months(wallet_card.opened_on, rule.intro_months))
        for cap in card.cap_groups:
            points.update((cap.valid_from, cap.valid_to or date.min))
        for sel in wallet_card.choice_selections:
            points.update((sel.valid_from, sel.valid_to or date.min))
        points.discard(date.min)
        ratio = any(r.ratio_tiers for r in card.earn_rules)
        return _DateKeys(
            breakpoints=tuple(sorted(points)),
            by_quarter=bool(card.rotating),
            by_month=ratio,
            by_amount=ratio or any(r.min_transaction_cents is not None for r in card.earn_rules),
        )

    def key(self, spend: Spend) -> tuple[object, ...]:
        on = spend.occurred_on
        return (
            bisect_right(self.breakpoints, on),
            (on.year, quarter_of(on)) if self.by_quarter else None,
            (on.year, on.month) if self.by_month else None,
            abs(spend.amount_cents) if self.by_amount else None,
            spend.category,
            spend.merchant,
            spend.merchant_category,
            spend.via_portal,
        )


class MatchCache:
    """Memoized rule matching (`earn.candidates_for`) for simulations.

    Matching depends only on the card and the purchase, never on the rest of the wallet or
    on cap usage, and it depends on the purchase's date only through `_DateKeys`. So one
    match serves every purchase with the same category, merchant, portal flag (and amount
    or quarter or month where they matter) between two breakpoints, and a what-if's
    before and after simulations share the cache.

    Keyed by the wallet card object; the cache keeps a reference to every card it has
    seen, so an object id is never reused while the cache lives.
    """

    def __init__(self) -> None:
        self._memo: dict[tuple[int, tuple[object, ...]], _Match] = {}
        self._cards: dict[int, tuple[WalletCard, _DateKeys]] = {}

    def match(self, wallet_card: WalletCard, spend: Spend, ctx: EngineContext) -> _Match:
        entry = self._cards.get(id(wallet_card))
        if entry is None:
            entry = (wallet_card, _DateKeys.of(wallet_card))
            self._cards[id(wallet_card)] = entry
        key = (id(wallet_card), entry[1].key(spend))
        found = self._memo.get(key)
        if found is None:
            candidates, notes = candidates_for(wallet_card, spend, ctx)
            rates = [c.rule.multiplier for c in candidates]
            rates += [c.cap.rate_after_cap for c in candidates if c.cap is not None]
            found = _Match(candidates, notes, max(rates, default=Decimal(0)))
            self._memo[key] = found
        return found


@dataclass(slots=True)
class _Run:
    wallet: Sequence[WalletCard]
    pool: Sequence[WalletCard]
    ctx: EngineContext
    ledger: CapLedger
    cache: MatchCache

    def earn(self, w: WalletCard, spend: Spend) -> EarnResult:
        m = self.cache.match(w, spend, self.ctx)
        return earn(spend, w, self.pool, self.ctx, self.ledger, matched=(m.candidates, m.notes))

    def best(self, txn: Transaction, spend: Spend) -> EarnResult | None:
        """The open card that earns the most for the purchase `spend`.

        Ties go to the card actually used, then to the card listed first. Cards are tried
        from the highest possible value down and the search stops once no remaining card
        could win: a card can't earn more than amount x its top rate x its program's cpp,
        so the result is exactly the same as trying every card.
        """
        on = spend.occurred_on
        ranked: list[tuple[Decimal, int, WalletCard]] = []
        for position, w in enumerate(self.wallet):
            if not w.is_open_on(on):
                continue
            m = self.cache.match(w, spend, self.ctx)
            program = earning_program(w, self.pool, on)
            top = points_for(spend.amount_cents, m.top_rate)
            bound = points_value_cents(top, program, self.ctx)
            priority = -1 if w.id == txn.user_card_id else position
            ranked.append((bound, priority, w))
        ranked.sort(key=lambda r: (-r[0], r[1]))

        best: EarnResult | None = None
        best_priority = 0
        for bound, priority, w in ranked:
            if best is not None and (
                bound < best.value_cents or (bound == best.value_cents and priority > best_priority)
            ):
                break
            result = self.earn(w, spend)
            if (
                best is None
                or result.value_cents > best.value_cents
                or (result.value_cents == best.value_cents and priority < best_priority)
            ):
                best, best_priority = result, priority
        return best


def _refund_card(
    txn: Transaction,
    by_id: dict[str, WalletCard],
    last_card: dict[tuple[str, str | None], str],
) -> WalletCard | None:
    previous = last_card.get((txn.spend.category, txn.spend.merchant))
    if previous is not None:
        return by_id[previous]
    return by_id.get(txn.user_card_id) if txn.user_card_id is not None else None


def simulate(
    transactions: Iterable[Transaction],
    wallet: Sequence[WalletCard],
    ctx: EngineContext,
    household: Sequence[WalletCard] = (),
) -> Simulation:
    """Route every transaction to its best card in `wallet` (see the module docstring).

    `household` holds other members' cards: never used for a purchase, they only unlock
    household pooling.
    """
    txns = order(transactions)
    return simulate_prepared(txns, prepare_wallet(wallet, txns, ctx), ctx, household)


def simulate_prepared(
    txns: Sequence[Transaction],
    wallet: Sequence[WalletCard],
    ctx: EngineContext,
    household: Sequence[WalletCard] = (),
    cache: MatchCache | None = None,
) -> Simulation:
    """`simulate` for transactions already in `order` and a wallet from `prepare_wallet`.

    Simulations may share one `cache`; reuse the same prepared card objects for the
    cards they have in common so the cache hits.
    """
    run = _Run(wallet, [*wallet, *household], ctx, CapLedger(), cache or MatchCache())
    by_id = {w.id: w for w in wallet}
    last_card: dict[tuple[str, str | None], str] = {}
    routed: list[Routed] = []
    value_by_card: dict[str, Decimal] = defaultdict(Decimal)
    value_by_category: dict[str, Decimal] = defaultdict(Decimal)
    spend_by_card: dict[str, int] = defaultdict(int)
    purchases_by_card: dict[str, int] = defaultdict(int)
    purchases = 0

    for txn in txns:
        spend = txn.spend
        result: EarnResult | None
        if spend.amount_cents >= 0:
            purchases += spend.amount_cents
            result = run.best(txn, spend)
            if result is not None:
                last_card[(spend.category, spend.merchant)] = result.user_card_id
                purchases_by_card[result.user_card_id] += spend.amount_cents
        else:
            card = _refund_card(txn, by_id, last_card)
            if card is None:
                found = run.best(txn, replace(spend, amount_cents=-spend.amount_cents))
                card = by_id[found.user_card_id] if found is not None else None
            result = earn(spend, card, run.pool, ctx, run.ledger) if card is not None else None

        if result is not None:
            run.ledger.apply(result.cap_deltas)
            value_by_card[result.user_card_id] += result.value_cents
            spend_by_card[result.user_card_id] += spend.amount_cents
        value = result.value_cents if result is not None else Decimal(0)
        value_by_category[spend.category] += value
        routed.append(
            Routed(
                transaction_id=txn.id,
                occurred_on=spend.occurred_on,
                amount_cents=spend.amount_cents,
                category=spend.category,
                user_card_id=result.user_card_id if result is not None else None,
                program=result.program if result is not None else None,
                points=result.points if result is not None else Decimal(0),
                value_cents=value,
            )
        )

    return Simulation(
        routed=tuple(routed),
        wallet=tuple(wallet),
        total_cents=sum((r.value_cents for r in routed), Decimal(0)),
        value_by_card=dict(value_by_card),
        value_by_category=dict(value_by_category),
        spend_by_card=dict(spend_by_card),
        purchases_cents=purchases,
        purchases_by_card=dict(purchases_by_card),
    )
