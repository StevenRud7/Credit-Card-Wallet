"""Statement credits tracker (PROJECT_BRIEF.md 8.8).

Periods (also used for points awards, e.g. free-night certificates)
  Every period is [start, end): `end` is the next reset.
  - calendar basis: the calendar month, quarter (Jan/Apr/Jul/Oct), half year (Jan-Jun,
    Jul-Dec) or year. Every N years counts N-year blocks from January 1 of the year the
    card was opened (a 4-year credit on a card opened in 2025: 2025-2028, 2029-2032).
  - cardmember_year basis: counted from the open date. Monthly, quarterly, semiannual and
    annual periods start every 1, 3, 6 or 12 months after the open date; every N years
    starts on every Nth anniversary. Late-month open dates clamp like caps (opened Jan 31:
    Feb 28, Mar 31, ...; opened Feb 29: Feb 28 in other years).

Usage
  `used` maps (credit key, period start) to the cents used in that period (the shape of
  the credit_usage table). Usage above the credit's amount counts as the full amount.

Spend-unlocked credits (`unlock_spend_cents`)
  Locked until the card's net purchases in the calendar year (refunds included, from
  January 1 through the check date) reach the threshold; then unlocked for the rest of
  that calendar year. A locked credit has nothing left to use.

Expected value
  `expected_yearly_cents` values a credit at a usage percentage (default 50%: people
  rarely use every credit in full; fit analysis lets the user change it).
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from app.domain.best_card import format_usd
from app.domain.periods import add_months
from app.domain.types import (
    CardTerms,
    Credit,
    CreditFrequency,
    EngineContext,
    PointsAward,
    ResetBasis,
    Transaction,
    WalletCard,
    in_effect,
)
from app.domain.valuation import points_value_cents

# Fit analysis default: half of each credit's yearly value is realistically used.
DEFAULT_USAGE_PCT = Decimal(50)

type Periodic = Credit | PointsAward
# (credit key, period start) -> cents used in that period
type CreditUsage = Mapping[tuple[str, date], int]

_MONTHS: dict[CreditFrequency, int] = {
    CreditFrequency.MONTHLY: 1,
    CreditFrequency.QUARTERLY: 3,
    CreditFrequency.SEMIANNUAL: 6,
    CreditFrequency.ANNUAL: 12,
}

_EVERY: dict[CreditFrequency, str] = {
    CreditFrequency.MONTHLY: "each month",
    CreditFrequency.QUARTERLY: "each quarter",
    CreditFrequency.SEMIANNUAL: "every six months",
    CreditFrequency.ANNUAL: "each year",
}


def _period_months(terms: Periodic) -> int:
    if terms.frequency is CreditFrequency.EVERY_N_YEARS:
        return 12 * (terms.every_n_years or 1)
    return _MONTHS[terms.frequency]


def credit_period(terms: Periodic, on: date, opened_on: date) -> tuple[date, date]:
    """The [start, end) period containing `on` (see the module docstring)."""
    if on < opened_on:
        raise ValueError(f"{terms.key}: {on} is before the card was opened ({opened_on})")
    months = _period_months(terms)
    if terms.reset_basis is ResetBasis.CARDMEMBER_YEAR:
        diff = (on.year - opened_on.year) * 12 + on.month - opened_on.month
        k = diff // months
        if add_months(opened_on, months * k) > on:
            k -= 1
        return add_months(opened_on, months * k), add_months(opened_on, months * (k + 1))
    if terms.frequency is CreditFrequency.EVERY_N_YEARS:
        n = terms.every_n_years or 1
        first = opened_on.year + n * ((on.year - opened_on.year) // n)
        return date(first, 1, 1), date(first + n, 1, 1)
    start_month = (on.month - 1) // months * months + 1
    start = date(on.year, start_month, 1)
    return start, add_months(start, months)


def periods_per_year(terms: Periodic) -> Decimal:
    """How many periods fit in a year (1/N for every N years)."""
    return Decimal(12) / Decimal(_period_months(terms))


def yearly_value_cents(credit: Credit) -> Decimal:
    """A credit's full value over a year (e.g. $10 a month = 12000)."""
    return credit.amount_cents * periods_per_year(credit)


def expected_yearly_cents(credit: Credit, usage_pct: Decimal = DEFAULT_USAGE_PCT) -> Decimal:
    """The credit's yearly value at a usage percentage (0-100)."""
    if not Decimal(0) <= usage_pct <= Decimal(100):
        raise ValueError("usage_pct must be between 0 and 100")
    return yearly_value_cents(credit) * usage_pct / 100


def award_value_cents(award: PointsAward, ctx: EngineContext) -> Decimal:
    """One award's value: points x the program's effective cents per point."""
    return points_value_cents(Decimal(award.points), award.program, ctx)


def yearly_award_cents(award: PointsAward, ctx: EngineContext) -> Decimal:
    """An award's value over a year (one free night a year = its points value)."""
    return award_value_cents(award, ctx) * periods_per_year(award)


def expected_yearly_benefits_cents(
    terms: CardTerms,
    on: date,
    ctx: EngineContext,
    usage_pct: Decimal = DEFAULT_USAGE_PCT,
    yearly_spend_cents: int | None = None,
) -> Decimal:
    """Credits plus awards in effect on `on`, per year, at `usage_pct`.

    A spend-unlocked benefit counts only when `yearly_spend_cents` (the card's spending
    over the year) reaches its threshold; None skips them.
    """

    def unlocked(threshold: int | None) -> bool:
        if threshold is None:
            return True
        return yearly_spend_cents is not None and yearly_spend_cents >= threshold

    total = Decimal(0)
    for credit in terms.credits:
        if in_effect(credit.valid_from, credit.valid_to, on) and unlocked(
            credit.unlock_spend_cents
        ):
            total += expected_yearly_cents(credit, usage_pct)
    for award in terms.awards:
        if in_effect(award.valid_from, award.valid_to, on) and unlocked(award.unlock_spend_cents):
            total += yearly_award_cents(award, ctx) * usage_pct / 100
    return total


def calendar_year_spend(card_id: str, transactions: Iterable[Transaction], through: date) -> int:
    """Net purchases on the card from January 1 of `through`'s year through `through`."""
    start = date(through.year, 1, 1)
    total = sum(
        t.spend.amount_cents
        for t in transactions
        if t.user_card_id == card_id and start <= t.spend.occurred_on <= through
    )
    return max(0, total)


@dataclass(frozen=True, slots=True)
class CreditStatus:
    user_card_id: str
    key: str
    name: str
    amount_cents: int
    frequency: CreditFrequency
    reset_basis: ResetBasis
    period_start: date
    # Exclusive end of the period = the next reset.
    period_end: date
    used_cents: int
    left_cents: int
    locked: bool
    unlock_spend_cents: int | None
    # The card's net purchases this calendar year (for spend-unlocked credits).
    year_spend_cents: int
    reasons: tuple[str, ...]

    @property
    def next_reset(self) -> date:
        return self.period_end


def _how_often(credit: Credit) -> str:
    if credit.frequency is CreditFrequency.EVERY_N_YEARS:
        return f"every {credit.every_n_years} years"
    return _EVERY[credit.frequency]


def credit_status(
    wallet_card: WalletCard,
    credit: Credit,
    as_of: date,
    used: CreditUsage,
    transactions: Iterable[Transaction] = (),
) -> CreditStatus:
    """One credit's current period, usage and next reset on `as_of`."""
    start, end = credit_period(credit, as_of, wallet_card.opened_on)
    raw = used.get((credit.key, start), 0)
    if raw < 0:
        raise ValueError(f"{credit.key}: used cents can't be negative")
    used_cents = min(raw, credit.amount_cents)
    year_spend = 0
    locked = False
    reasons: list[str] = []
    basis = "your card anniversary" if credit.reset_basis is ResetBasis.CARDMEMBER_YEAR else ""
    if credit.unlock_spend_cents is not None:
        year_spend = calendar_year_spend(wallet_card.id, transactions, as_of)
        locked = year_spend < credit.unlock_spend_cents
        if locked:
            reasons.append(
                f"Locked until you spend {format_usd(credit.unlock_spend_cents)} on this card "
                f"in {as_of.year} ({format_usd(year_spend)} so far)"
            )
        else:
            reasons.append(
                f"Unlocked for {as_of.year}: {format_usd(year_spend)} spent of the "
                f"{format_usd(credit.unlock_spend_cents)} needed"
            )
    left = 0 if locked else credit.amount_cents - used_cents
    reasons.append(
        f"{format_usd(credit.amount_cents)} {_how_often(credit)}"
        + (f", counted from {basis}" if basis else "")
    )
    reasons.append(
        f"{format_usd(used_cents)} used, {format_usd(left)} left; resets on {end.isoformat()}"
    )
    return CreditStatus(
        user_card_id=wallet_card.id,
        key=credit.key,
        name=credit.name,
        amount_cents=credit.amount_cents,
        frequency=credit.frequency,
        reset_basis=credit.reset_basis,
        period_start=start,
        period_end=end,
        used_cents=used_cents,
        left_cents=left,
        locked=locked,
        unlock_spend_cents=credit.unlock_spend_cents,
        year_spend_cents=year_spend,
        reasons=tuple(reasons),
    )


def credit_statuses(
    wallet_card: WalletCard,
    as_of: date,
    used: CreditUsage,
    transactions: Iterable[Transaction] = (),
) -> tuple[CreditStatus, ...]:
    """Every credit in effect on `as_of` for an open card (none for a closed card)."""
    if not wallet_card.is_open_on(as_of):
        return ()
    txns = list(transactions)
    return tuple(
        credit_status(wallet_card, credit, as_of, used, txns)
        for credit in wallet_card.card.credits
        if in_effect(credit.valid_from, credit.valid_to, as_of)
    )


def used_in_window(
    credits: Iterable[Credit], used: CreditUsage, start: date, end: date
) -> dict[str, int]:
    """Cents used per credit in periods that START within [start, end] (each capped at the
    credit's amount). Used by the annual fee check."""
    amounts = {c.key: c.amount_cents for c in credits}
    out: dict[str, int] = {}
    for (key, period_start), cents in used.items():
        if key in amounts and start <= period_start <= end:
            if cents < 0:
                raise ValueError(f"{key}: used cents can't be negative")
            out[key] = out.get(key, 0) + min(cents, amounts[key])
    return out
