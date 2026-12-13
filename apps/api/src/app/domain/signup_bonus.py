"""Sign-up bonus tracker (PROJECT_BRIEF.md 8.9).

Window
  The open date is day 1, so a 90-day window opened Jan 1 ends on Mar 31: `deadline` is
  the LAST qualifying day (open date + window_days - 1). Spending on the deadline counts.

Progress
  Net purchases on this card from the open date through min(check date, deadline):
  refunds inside the window reduce progress (issuers count net purchases); never below
  zero. `met_on` is the first day the running total reached the minimum.

Pace
  - required: the remaining amount over the full days left AFTER the check date (today's
    spending is already in the progress). Daily and monthly (a month = 365/12 days), in
    cents rounded up. On the deadline itself the whole remainder is due today.
  - the user's average: net purchases on ALL the member's cards over the last 90 days
    (`AVERAGE_WINDOW_DAYS`, ending on the check date), or since their first transaction
    if that is more recent. The bonus card can take that spending, so this is the pace
    they could put on it. Rounded down to whole cents (conservative).
  - the card's own pace since opening is also reported.

Status
  met (minimum reached) > missed (after the deadline) > on track (progress + average
  daily pace x days left reaches the minimum) > at risk.
"""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from dataclasses import dataclass, replace
from datetime import date, timedelta
from decimal import ROUND_CEILING, Decimal
from enum import StrEnum

from app.domain.best_card import format_usd
from app.domain.earn import earning_program
from app.domain.types import EngineContext, SignupBonus, Transaction, WalletCard, in_effect
from app.domain.valuation import points_value_cents

AVERAGE_WINDOW_DAYS = 90
DAYS_PER_MONTH = Decimal(365) / Decimal(12)


class BonusStatus(StrEnum):
    MET = "met"
    ON_TRACK = "on_track"
    AT_RISK = "at_risk"
    MISSED = "missed"


@dataclass(frozen=True, slots=True)
class BonusProgress:
    user_card_id: str
    as_of: date
    min_spend_cents: int
    deadline: date
    progress_cents: int
    remaining_cents: int
    met_on: date | None
    # Full days left after `as_of`, through the deadline.
    days_left: int
    required_daily_cents: int
    required_monthly_cents: int
    average_daily_cents: int
    average_monthly_cents: int
    average_window_days: int
    card_daily_cents: int
    projected_cents: int
    # When the average pace reaches the minimum (None if met, missed or no spending).
    projected_met_on: date | None
    status: BonusStatus
    value_cents: Decimal
    reasons: tuple[str, ...]


def _ceil_div(a: int | Decimal, b: int | Decimal) -> int:
    # Not -(-a // b): Decimal floor division truncates toward zero.
    return int((Decimal(a) / Decimal(b)).to_integral_value(rounding=ROUND_CEILING))


def bonus_for(wallet_card: WalletCard) -> SignupBonus | None:
    """The offer in effect on the open date (the earliest one for older open dates)."""
    bonuses = wallet_card.card.signup_bonuses
    for bonus in bonuses:
        if in_effect(bonus.valid_from, bonus.valid_to, wallet_card.opened_on):
            return bonus
    earliest = min(bonuses, key=lambda b: b.valid_from, default=None)
    if earliest is not None and wallet_card.opened_on < earliest.valid_from:
        return earliest
    return None


def bonus_value_cents(
    bonus: SignupBonus,
    wallet_card: WalletCard,
    ctx: EngineContext,
    on: date,
    wallet: Sequence[WalletCard] = (),
) -> Decimal:
    """Cash bonuses at face value; points at the program's cpp. Points in the card's own
    program follow its pooling (e.g. Freedom points worth Ultimate Rewards)."""
    if bonus.cents is not None:
        return Decimal(bonus.cents)
    program = bonus.program or wallet_card.card.program
    if program == wallet_card.card.program:
        program = earning_program(wallet_card, [wallet_card, *wallet], on)
    return points_value_cents(Decimal(bonus.points or 0), program, ctx)


def average_daily_cents(transactions: Sequence[Transaction], as_of: date) -> tuple[int, int]:
    """(average daily net purchases, days averaged over); see the module docstring."""
    start = as_of - timedelta(days=AVERAGE_WINDOW_DAYS - 1)
    dates = [t.spend.occurred_on for t in transactions if t.spend.occurred_on <= as_of]
    if not dates:
        return 0, 0
    start = max(start, min(dates))
    days = (as_of - start).days + 1
    total = sum(t.spend.amount_cents for t in transactions if start <= t.spend.occurred_on <= as_of)
    return max(0, total) // days, days


def bonus_progress(
    wallet_card: WalletCard,
    transactions: Iterable[Transaction],
    ctx: EngineContext,
    as_of: date,
    *,
    bonus: SignupBonus | None = None,
    wallet: Sequence[WalletCard] = (),
) -> BonusProgress:
    """Track the card's sign-up bonus on `as_of`.

    `transactions` are the member's transactions on all cards (for the average pace);
    `bonus` overrides the catalog offer (e.g. a targeted offer); `wallet` lets points
    bonuses follow pooling.
    """
    bonus = bonus or bonus_for(wallet_card)
    if bonus is None:
        raise ValueError(f"{wallet_card.card.slug} has no sign-up bonus")
    if as_of < wallet_card.opened_on:
        raise ValueError("the check date is before the card was opened")
    txns = sorted(transactions, key=lambda t: (t.spend.occurred_on, t.id))
    opened = wallet_card.opened_on
    deadline = opened + timedelta(days=bonus.window_days - 1)

    progress, met_on = _progress(wallet_card, txns, bonus, min(as_of, deadline))
    remaining = 0 if met_on is not None else max(0, bonus.min_spend_cents - progress)

    days_left = max(0, (deadline - as_of).days)
    due_days = max(1, days_left)
    open_window = remaining > 0 and as_of <= deadline
    required_daily = _ceil_div(remaining, due_days) if open_window else 0
    required_monthly = _ceil_div(remaining * DAYS_PER_MONTH, due_days) if open_window else 0
    avg_daily, avg_days = average_daily_cents(txns, as_of)
    card_total = sum(
        t.spend.amount_cents
        for t in txns
        if t.user_card_id == wallet_card.id and opened <= t.spend.occurred_on <= as_of
    )
    card_daily = max(0, card_total) // ((as_of - opened).days + 1)

    projected = progress + avg_daily * days_left
    projected_met_on: date | None = None
    if met_on is not None:
        status = BonusStatus.MET
    elif as_of > deadline:
        status = BonusStatus.MISSED
    else:
        status = BonusStatus.ON_TRACK if projected >= bonus.min_spend_cents else BonusStatus.AT_RISK
        if avg_daily > 0:
            projected_met_on = as_of + timedelta(days=_ceil_div(remaining, avg_daily))

    result = BonusProgress(
        user_card_id=wallet_card.id,
        as_of=as_of,
        min_spend_cents=bonus.min_spend_cents,
        deadline=deadline,
        progress_cents=progress,
        remaining_cents=remaining,
        met_on=met_on,
        days_left=days_left,
        required_daily_cents=required_daily,
        required_monthly_cents=required_monthly,
        average_daily_cents=avg_daily,
        average_monthly_cents=int(avg_daily * DAYS_PER_MONTH),
        average_window_days=avg_days,
        card_daily_cents=card_daily,
        projected_cents=projected,
        projected_met_on=projected_met_on,
        status=status,
        value_cents=bonus_value_cents(bonus, wallet_card, ctx, as_of, wallet),
        reasons=(),
    )
    return replace(result, reasons=_reasons(result))


def _progress(
    wallet_card: WalletCard, txns: Sequence[Transaction], bonus: SignupBonus, through: date
) -> tuple[int, date | None]:
    """Net purchases on the card from opening through `through`, and the first day the
    running total reached the minimum."""
    running = 0
    met_on: date | None = wallet_card.opened_on if bonus.min_spend_cents == 0 else None
    for t in txns:
        on = t.spend.occurred_on
        if t.user_card_id == wallet_card.id and wallet_card.opened_on <= on <= through:
            running += t.spend.amount_cents
            if met_on is None and running >= bonus.min_spend_cents:
                met_on = on
    return max(0, running), met_on


def _reasons(p: BonusProgress) -> tuple[str, ...]:
    reasons = [
        f"Bonus worth {format_usd(p.value_cents)} after {format_usd(p.min_spend_cents)} of "
        f"purchases by {p.deadline.isoformat()}"
    ]
    if p.status is BonusStatus.MET and p.met_on is not None:
        reasons.append(f"Minimum spend met on {p.met_on.isoformat()}")
        return tuple(reasons)
    if p.status is BonusStatus.MISSED:
        reasons.append(
            f"Missed: {format_usd(p.progress_cents)} of {format_usd(p.min_spend_cents)} "
            f"by {p.deadline.isoformat()}"
        )
        return tuple(reasons)
    reasons.append(
        f"{format_usd(p.remaining_cents)} to go, {p.days_left} days left: about "
        f"{format_usd(p.required_daily_cents)} a day or "
        f"{format_usd(p.required_monthly_cents)} a month"
    )
    reasons.append(
        f"You usually spend about {format_usd(p.average_monthly_cents)} a month across "
        f"your cards (last {p.average_window_days} days)"
    )
    if p.status is BonusStatus.ON_TRACK and p.projected_met_on is not None:
        reasons.append(
            f"On track: at that pace you'd reach it around {p.projected_met_on.isoformat()}"
        )
    else:
        reasons.append(
            f"At risk: at that pace you'd reach {format_usd(p.projected_cents)} of "
            f"{format_usd(p.min_spend_cents)} by the deadline"
        )
    if p.card_daily_cents < p.required_daily_cents:
        card_monthly = int(p.card_daily_cents * DAYS_PER_MONTH)
        reasons.append(
            f"On this card alone you're averaging {format_usd(card_monthly)} a month: "
            "put more of your spending on it"
        )
    return tuple(reasons)
