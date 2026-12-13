"""Annual fee check (PROJECT_BRIEF.md 8.7).

Fee dates
  The fee for cardmember year k (k = 0 is the first year) posts on the open date plus k
  years (a Feb 29 open date posts on Feb 28 in other years). The first year's fee is the
  fee row's `first_year_fee_cents` when set, else its annual fee; later years use the
  annual fee of the row in effect on that date. A date before every fee row uses the
  earliest row (a card's first verified terms also apply before they were verified, like
  `engine_loader.backfill_first_terms`). The NEXT fee date is the first anniversary after
  the check date (a fee posting today belongs to the year that started today).

Windows
  - trailing 12 months: the 12 months ending on the check date (inclusive). Its fee is the
    NEXT fee: "is the card worth paying for another year?"
  - cardmember year: from the last anniversary (or the open date) to the check date. Its
    fee is the one charged for this cardmember year.
  Only the window's transactions are used; caps start empty at the window start.

Value, two ways
  - simple: rewards actually earned on this card + credits used + awards - fee.
  - beyond next-best: the wallet's best-card simulation (simulate.py) with this card,
    minus the same without it, is what the card adds over the user's other cards
    (including points it makes worth more by pooling); + credits used + awards - fee.
  Credits used come from usage per (credit key, period start), counting periods that
  start in the window. Awards in effect at the window end count once (one year's
  certificate), valued at points x cpp, if spend-unlocked ones were unlocked in a
  calendar year overlapping the window, and unless `awards_used` marks them unused.

Downgrades
  Each candidate product (from product_change_paths) replaces this card, keeping its id
  and open date (a product change keeps the account). Its value beyond next-best over the
  trailing 12 months, plus its credits and awards at the usage percentage, minus its
  annual fee, is compared with keeping the current card. Best first.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, replace
from datetime import date, timedelta
from decimal import Decimal

from app.domain.best_card import format_usd
from app.domain.credits import (
    DEFAULT_USAGE_PCT,
    CreditUsage,
    award_value_cents,
    calendar_year_spend,
    expected_yearly_benefits_cents,
    used_in_window,
)
from app.domain.cycles import derive_cycle_state
from app.domain.earn import CapLedger, earn
from app.domain.periods import add_months
from app.domain.scoring import order
from app.domain.simulate import MatchCache, hypothetical_card, prepare_wallet, simulate_prepared
from app.domain.types import (
    CardTerms,
    EngineContext,
    Fee,
    Transaction,
    WalletCard,
    in_effect,
)


def fee_terms_on(terms: CardTerms, on: date) -> Fee | None:
    """The fee row in effect on `on`; the earliest row for dates before every row."""
    for fee in terms.fees:
        if in_effect(fee.valid_from, fee.valid_to, on):
            return fee
    earliest = min(terms.fees, key=lambda f: f.valid_from, default=None)
    if earliest is not None and on < earliest.valid_from:
        return earliest
    return None


def ongoing_fee_cents(terms: CardTerms, on: date) -> int:
    """The regular (not first-year) annual fee in effect on `on` (0 if none)."""
    fee = fee_terms_on(terms, on)
    return fee.annual_fee_cents if fee is not None else 0


def cardmember_year_index(opened_on: date, on: date) -> int:
    """k such that `on` falls in cardmember year k (0 = the first year)."""
    if on < opened_on:
        raise ValueError(f"{on} is before the card was opened ({opened_on})")
    k = on.year - opened_on.year
    while add_months(opened_on, 12 * k) > on:
        k -= 1
    return k


def fee_date(opened_on: date, year_index: int) -> date:
    return add_months(opened_on, 12 * year_index)


def fee_for_year(terms: CardTerms, opened_on: date, year_index: int) -> int:
    """The fee that posts for cardmember year `year_index`."""
    fee = fee_terms_on(terms, fee_date(opened_on, year_index))
    if fee is None:
        return 0
    if year_index == 0 and fee.first_year_fee_cents is not None:
        return fee.first_year_fee_cents
    return fee.annual_fee_cents


@dataclass(frozen=True, slots=True)
class FeeWindow:
    start: date
    end: date  # inclusive
    # Rewards actually earned on this card in the window.
    rewards_cents: Decimal
    # What the card adds over the user's other cards (beyond next-best).
    marginal_rewards_cents: Decimal
    credits_cents: int
    awards_cents: Decimal
    fee_cents: int

    @property
    def simple_net_cents(self) -> Decimal:
        return self.rewards_cents + self.credits_cents + self.awards_cents - self.fee_cents

    @property
    def net_cents(self) -> Decimal:
        """Beyond next-best: marginal rewards + credits + awards - fee."""
        return self.marginal_rewards_cents + self.credits_cents + self.awards_cents - self.fee_cents


@dataclass(frozen=True, slots=True)
class DowngradeOption:
    slug: str
    name: str
    fee_cents: int
    marginal_rewards_cents: Decimal
    # Credits and awards at the usage percentage.
    benefits_cents: Decimal
    net_cents: Decimal
    # net_cents - the current card's trailing-12-month net (positive = better).
    gain_cents: Decimal
    reasons: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class FeeCheck:
    user_card_id: str
    card_name: str
    as_of: date
    next_fee_date: date | None
    next_fee_cents: int
    trailing_12_months: FeeWindow
    cardmember_year: FeeWindow
    downgrades: tuple[DowngradeOption, ...]
    reasons: tuple[str, ...]

    @property
    def earns_its_fee(self) -> bool:
        return self.trailing_12_months.net_cents >= 0


def next_fee_date(wallet_card: WalletCard, as_of: date) -> date | None:
    """The first anniversary after `as_of`, or None if the card is closed by then."""
    k = cardmember_year_index(wallet_card.opened_on, as_of) + 1
    due = fee_date(wallet_card.opened_on, k)
    if wallet_card.closed_on is not None and wallet_card.closed_on <= due:
        return None
    return due


def _earned_on_card(
    wallet_card: WalletCard,
    txns: Sequence[Transaction],
    wallet: Sequence[WalletCard],
    pool: Sequence[WalletCard],
    ctx: EngineContext,
) -> Decimal:
    """Rewards the card actually earned on its own transactions (in order, own caps)."""
    prepared = {w.id: w for w in derive_cycle_state(wallet, txns, ctx)}
    card = prepared[wallet_card.id]
    pool = [prepared.get(w.id, w) for w in pool]
    ledger = CapLedger()
    total = Decimal(0)
    for t in txns:
        if t.user_card_id == wallet_card.id:
            result = earn(t.spend, card, pool, ctx, ledger)
            ledger.apply(result.cap_deltas)
            total += result.value_cents
    return total


def _awards_cents(
    wallet_card: WalletCard,
    start: date,
    end: date,
    *,
    transactions: Sequence[Transaction],
    ctx: EngineContext,
    awards_used: Mapping[str, bool] | None,
) -> tuple[Decimal, list[str]]:
    total = Decimal(0)
    notes: list[str] = []
    for award in wallet_card.card.awards:
        if not in_effect(award.valid_from, award.valid_to, end):
            continue
        if awards_used is not None and not awards_used.get(award.key, True):
            continue
        if award.unlock_spend_cents is not None:
            years = range(start.year, end.year + 1)
            spent = max(
                calendar_year_spend(wallet_card.id, transactions, min(date(y, 12, 31), end))
                for y in years
            )
            if spent < award.unlock_spend_cents:
                notes.append(
                    f"{award.name} not earned: needs {format_usd(award.unlock_spend_cents)} "
                    f"of spending in a calendar year"
                )
                continue
        value = award_value_cents(award, ctx)
        total += value
        notes.append(f"{award.name}: {award.points:,} points, worth {format_usd(value)}")
    return total, notes


@dataclass(slots=True)
class _Checker:
    wallet_card: WalletCard
    wallet: Sequence[WalletCard]
    household: Sequence[WalletCard]
    transactions: Sequence[Transaction]
    ctx: EngineContext
    credits_used: CreditUsage
    awards_used: Mapping[str, bool] | None

    def window_txns(self, start: date, end: date) -> list[Transaction]:
        return order(t for t in self.transactions if start <= t.spend.occurred_on <= end)

    def window(self, start: date, end: date, fee_cents: int) -> tuple[FeeWindow, list[str]]:
        txns = self.window_txns(start, end)
        prepared = prepare_wallet(self.wallet, txns, self.ctx)
        cache = MatchCache()
        with_card = simulate_prepared(txns, prepared, self.ctx, self.household, cache)
        without = [w for w in prepared if w.id != self.wallet_card.id]
        without_card = simulate_prepared(txns, without, self.ctx, self.household, cache)
        credits = sum(
            used_in_window(self.wallet_card.card.credits, self.credits_used, start, end).values()
        )
        awards, notes = _awards_cents(
            self.wallet_card,
            start,
            end,
            transactions=self.transactions,
            ctx=self.ctx,
            awards_used=self.awards_used,
        )

        rewards = _earned_on_card(
            self.wallet_card, txns, self.wallet, [*self.wallet, *self.household], self.ctx
        )
        return (
            FeeWindow(
                start=start,
                end=end,
                rewards_cents=rewards,
                marginal_rewards_cents=with_card.total_cents - without_card.total_cents,
                credits_cents=credits,
                awards_cents=awards,
                fee_cents=fee_cents,
            ),
            notes,
        )

    def downgrade(
        self, terms: CardTerms, start: date, end: date, usage_pct: Decimal, current_net: Decimal
    ) -> DowngradeOption:
        txns = self.window_txns(start, end)
        swapped = replace(
            hypothetical_card(
                terms,
                self.wallet_card.id,
                start,
                txns,
                self.ctx,
                member_id=self.wallet_card.member_id,
            ),
            opened_on=self.wallet_card.opened_on,
            closed_on=self.wallet_card.closed_on,
        )
        others = [w for w in self.wallet if w.id != self.wallet_card.id]
        prepared = prepare_wallet([*others, swapped], txns, self.ctx)
        cache = MatchCache()
        with_new = simulate_prepared(txns, prepared, self.ctx, self.household, cache)
        without = simulate_prepared(txns, prepared[:-1], self.ctx, self.household, cache)
        marginal = with_new.total_cents - without.total_cents
        benefits = expected_yearly_benefits_cents(
            terms, end, self.ctx, usage_pct, with_new.spend_by_card.get(swapped.id, 0)
        )
        fee = ongoing_fee_cents(terms, end)
        net = marginal + benefits - fee
        gain = net - current_net
        reasons = [
            f"Would add {format_usd(marginal)} a year over your other cards",
            f"Annual fee {format_usd(fee)}" if fee else "No annual fee",
        ]
        if benefits:
            reasons.append(f"Credits and awards worth {format_usd(benefits)} at {usage_pct}% use")
        reasons.append(
            f"{format_usd(gain)} a year better than keeping this card"
            if gain > 0
            else f"{format_usd(-gain)} a year worse than keeping this card"
        )
        return DowngradeOption(
            slug=terms.slug,
            name=terms.name,
            fee_cents=fee,
            marginal_rewards_cents=marginal,
            benefits_cents=benefits,
            net_cents=net,
            gain_cents=gain,
            reasons=tuple(reasons),
        )


def fee_check(
    wallet_card_id: str,
    wallet: Sequence[WalletCard],
    transactions: Iterable[Transaction],
    ctx: EngineContext,
    as_of: date,
    *,
    credits_used: CreditUsage | None = None,
    awards_used: Mapping[str, bool] | None = None,
    downgrade_to: Sequence[CardTerms] = (),
    household: Sequence[WalletCard] = (),
    usage_pct: Decimal = DEFAULT_USAGE_PCT,
) -> FeeCheck:
    """The annual fee check for one card on `as_of` (see the module docstring).

    `wallet` is the member's cards (the checked card included); `household` other
    members' cards (they only unlock household pooling). `awards_used` maps an award key
    to whether it was used (None: assume used).
    """
    wallet_card = next((w for w in wallet if w.id == wallet_card_id), None)
    if wallet_card is None:
        raise ValueError(f"card {wallet_card_id} is not in the wallet")
    if not wallet_card.is_open_on(as_of):
        raise ValueError(f"card {wallet_card_id} is not open on {as_of}")
    checker = _Checker(
        wallet_card,
        wallet,
        household,
        list(transactions),
        ctx,
        credits_used or {},
        awards_used,
    )
    terms = wallet_card.card
    opened = wallet_card.opened_on
    k = cardmember_year_index(opened, as_of)
    due = next_fee_date(wallet_card, as_of)
    next_fee = fee_for_year(terms, opened, k + 1) if due is not None else 0

    trailing_start = add_months(as_of + timedelta(days=1), -12)
    trailing, award_notes = checker.window(trailing_start, as_of, next_fee)
    member_year, _ = checker.window(fee_date(opened, k), as_of, fee_for_year(terms, opened, k))

    options = sorted(
        (
            checker.downgrade(t, trailing_start, as_of, usage_pct, trailing.net_cents)
            for t in downgrade_to
        ),
        key=lambda o: (-o.net_cents, o.slug),
    )

    reasons: list[str] = []
    if due is None:
        reasons.append("No more fees: the card closes before its next anniversary")
    elif next_fee:
        reasons.append(f"Next annual fee: {format_usd(next_fee)} on {due.isoformat()}")
    else:
        reasons.append("No annual fee")
    if trailing_start < opened:
        reasons.append(f"Only spending since {opened.isoformat()} (when the card was opened)")
    reasons.append(
        f"Last 12 months: {format_usd(trailing.rewards_cents)} earned on this card, "
        f"{format_usd(trailing.marginal_rewards_cents)} more than your other cards would "
        "have earned"
    )
    if trailing.credits_cents:
        reasons.append(f"Credits used: {format_usd(trailing.credits_cents)}")
    reasons.extend(award_notes)
    if trailing.fee_cents:
        if trailing.net_cents >= 0:
            reasons.append(
                f"Earns its {format_usd(trailing.fee_cents)} fee: "
                f"{format_usd(trailing.net_cents)} ahead beyond your other cards"
            )
        else:
            reasons.append(
                f"Doesn't earn its {format_usd(trailing.fee_cents)} fee: "
                f"{format_usd(-trailing.net_cents)} short beyond your other cards"
            )
    best = options[0] if options else None
    if best is not None and best.gain_cents > 0:
        reasons.append(
            f"Consider switching to {best.name} before the fee posts: "
            f"{format_usd(best.gain_cents)} a year better"
        )

    return FeeCheck(
        user_card_id=wallet_card.id,
        card_name=wallet_card.label,
        as_of=as_of,
        next_fee_date=due,
        next_fee_cents=next_fee,
        trailing_12_months=trailing,
        cardmember_year=member_year,
        downgrades=tuple(options),
        reasons=tuple(reasons),
    )
