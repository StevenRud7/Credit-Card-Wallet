"""Earned vs. optimal vs. missed, per transaction (PROJECT_BRIEF.md 8.5).

Definitions (all in cents of value, using effective cents-per-point):
- earned:  what the card actually used earned (0 for an unknown card).
- optimal: the best any card in the wallet could have earned for THIS transaction on its
  date: only cards open that day, against the caps as the user actually used them up
  to that point (transactions are processed in date order). The card actually used is
  always a candidate, so optimal >= earned.
- missed:  optimal - earned (>= 0).

Refunds reverse the earning of the card used; their optimal equals earned (missed 0).

Transactions are processed in (date, id) order, so the result never depends on the
order they were passed in.

Billing-cycle state (automatic top categories, spend-ratio tiers) is derived from all
the transactions first (cycles.py); the report carries that wallet for later lookups.

`household` holds OTHER household members' cards. They are never candidates for a
purchase; they only unlock household pooling (types.PoolingRule.household).
"""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from decimal import Decimal

from app.domain.cycles import derive_cycle_state
from app.domain.earn import CapLedger, EarnResult, earn
from app.domain.types import EngineContext, Transaction, WalletCard


@dataclass(frozen=True, slots=True)
class ScoredTransaction:
    transaction_id: str
    user_card_id: str | None
    earned_cents: Decimal
    optimal_cents: Decimal
    missed_cents: Decimal
    best_user_card_id: str | None
    earned: EarnResult | None
    best: EarnResult | None


@dataclass(frozen=True, slots=True)
class ScoreReport:
    transactions: tuple[ScoredTransaction, ...]
    earned_cents: Decimal
    optimal_cents: Decimal
    missed_cents: Decimal
    # Actual cap usage after all transactions (used by best-card lookups).
    ledger: CapLedger
    # The wallet with billing-cycle state filled in (use it for best-card lookups).
    wallet: tuple[WalletCard, ...] = ()


def order(transactions: Iterable[Transaction]) -> list[Transaction]:
    return sorted(transactions, key=lambda t: (t.spend.occurred_on, t.id))


def score(
    transactions: Iterable[Transaction],
    wallet: Sequence[WalletCard],
    ctx: EngineContext,
    ledger: CapLedger | None = None,
    household: Sequence[WalletCard] = (),
) -> ScoreReport:
    transactions = order(transactions)
    wallet = derive_cycle_state(wallet, transactions, ctx)
    pool = [*wallet, *household]
    by_id = {w.id: w for w in wallet}
    actual = ledger.copy() if ledger is not None else CapLedger()
    scored: list[ScoredTransaction] = []

    for txn in transactions:
        on = txn.spend.occurred_on
        used_card = by_id.get(txn.user_card_id) if txn.user_card_id else None
        earned = earn(txn.spend, used_card, pool, ctx, actual) if used_card else None
        earned_cents = earned.value_cents if earned else Decimal(0)

        best = earned
        if txn.spend.amount_cents > 0:
            for candidate in wallet:
                if candidate is used_card or not candidate.is_open_on(on):
                    continue
                result = earn(txn.spend, candidate, pool, ctx, actual)
                if best is None or result.value_cents > best.value_cents:
                    best = result
        optimal_cents = max(best.value_cents if best else Decimal(0), earned_cents)

        if earned is not None:
            actual.apply(earned.cap_deltas)

        scored.append(
            ScoredTransaction(
                transaction_id=txn.id,
                user_card_id=txn.user_card_id,
                earned_cents=earned_cents,
                optimal_cents=optimal_cents,
                missed_cents=optimal_cents - earned_cents,
                best_user_card_id=best.user_card_id if best else None,
                earned=earned,
                best=best,
            )
        )

    return ScoreReport(
        transactions=tuple(scored),
        earned_cents=sum((s.earned_cents for s in scored), Decimal(0)),
        optimal_cents=sum((s.optimal_cents for s in scored), Decimal(0)),
        missed_cents=sum((s.missed_cents for s in scored), Decimal(0)),
        ledger=actual,
        wallet=tuple(wallet),
    )
