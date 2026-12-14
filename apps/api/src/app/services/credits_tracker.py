"""Statement credits tracker (PROJECT_BRIEF.md 4.2, 8.8).

- Per card: each credit's current period, used, left, next reset and lock state (the
  engine's `credit_statuses`), plus the recent past periods so usage can be adjusted.
- Usage is recorded per credit and period in `credit_usage` (0 up to the credit's
  amount; only periods that have started; never before the card was opened).
- Overview: every open card's current credits, soonest reset first, flagging credits
  with money left that reset soon.
- Unused value: credits left unused in periods that ENDED inside a date range (and
  before today) count toward "missed value" (`unused_credits_cents`), separately from
  the earned/optimal/missed rewards math. A spend-locked credit was never available, so
  it isn't missed.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.domain import types as d
from app.domain.credits import CreditStatus, credit_period, credit_status, credit_statuses
from app.domain.credits import CreditUsage as UsageMap
from app.models import Card, CreditUsage, UserCard
from app.repositories.trackers import CreditUsageRepository
from app.services.tracker_context import (
    TrackerError,
    UserEngine,
    credit_rows,
    load_user_engine,
)

# Past periods listed per credit (for adjusting usage), and how far back.
HISTORY_DAYS = 366
MAX_HISTORY = 12
# Overview: a credit with money left "resets soon" within this many days.
RESETS_SOON_DAYS = 14


@dataclass(frozen=True, slots=True)
class CreditView:
    status: CreditStatus
    every_n_years: int | None
    # Past periods, newest first (start, end, used, left, locked at the period's end).
    history: tuple[CreditStatus, ...]


@dataclass(frozen=True, slots=True)
class CardCredits:
    user_card: UserCard
    card: Card
    as_of: date
    credits: list[CreditView]


@dataclass(frozen=True, slots=True)
class OverviewItem:
    user_card: UserCard
    card: Card
    status: CreditStatus
    days_until_reset: int
    resets_soon: bool


def _credit(wallet_card: d.WalletCard, key: str, on: date) -> d.Credit | None:
    """The credit with `key` in effect on `on`."""
    return next(
        (
            c
            for c in wallet_card.card.credits
            if c.key == key and d.in_effect(c.valid_from, c.valid_to, on)
        ),
        None,
    )


def _history(
    wallet_card: d.WalletCard,
    credit: d.Credit,
    current_start: date,
    usage: UsageMap,
    txns: list[d.Transaction],
) -> tuple[CreditStatus, ...]:
    out: list[CreditStatus] = []
    last_day = current_start - timedelta(days=1)
    stop = max(wallet_card.opened_on, current_start - timedelta(days=HISTORY_DAYS))
    while last_day >= stop and len(out) < MAX_HISTORY:
        if not d.in_effect(credit.valid_from, credit.valid_to, last_day):
            break
        status = credit_status(wallet_card, credit, last_day, usage, txns)
        out.append(status)
        last_day = status.period_start - timedelta(days=1)
    return tuple(out)


def unused_in_range(engine: UserEngine, date_from: date, date_to: date) -> int:
    """Cents of credits left unused in periods that ended within [date_from, date_to]
    (and before today), across the wallet."""
    last = min(date_to, engine.today - timedelta(days=1))
    total = 0
    for wallet_card in engine.wallet:
        usage = engine.usage_for(wallet_card.id)
        _, _, txns = engine.member_view(wallet_card)
        for credit in wallet_card.card.credits:
            day = last
            while day >= date_from and day >= wallet_card.opened_on:
                start, end = credit_period(credit, day, wallet_card.opened_on)
                last_day = end - timedelta(days=1)
                if last_day > last:
                    # The period containing `day` hasn't finished: step to the one before.
                    day = start - timedelta(days=1)
                    continue
                if d.in_effect(credit.valid_from, credit.valid_to, last_day) and (
                    wallet_card.is_open_on(last_day)
                ):
                    status = credit_status(wallet_card, credit, last_day, usage, txns)
                    total += status.left_cents
                day = start - timedelta(days=1)
    return total


async def unused_credits_cents(
    session: AsyncSession, user_id: UUID, date_from: date, date_to: date
) -> int:
    engine = await load_user_engine(session, user_id)
    return unused_in_range(engine, date_from, date_to)


class CreditsService:
    def __init__(self, session: AsyncSession, user_id: UUID) -> None:
        self.session = session
        self.user_id = user_id
        self.usage = CreditUsageRepository(session, user_id)

    async def card_credits(self, user_card_id: UUID) -> CardCredits:
        engine = await load_user_engine(self.session, self.user_id)
        return self._card_credits(engine, str(user_card_id))

    @staticmethod
    def _card_credits(engine: UserEngine, user_card_id: str) -> CardCredits:
        wallet_card = engine.card(user_card_id)
        user_card, card = engine.rows[wallet_card.id]
        _, _, txns = engine.member_view(wallet_card)
        usage = engine.usage_for(wallet_card.id)
        views: list[CreditView] = []
        for status in credit_statuses(wallet_card, engine.today, usage, txns):
            credit = _credit(wallet_card, status.key, engine.today)
            if credit is None:  # pragma: no cover - statuses only list credits in effect
                continue
            views.append(
                CreditView(
                    status=status,
                    every_n_years=credit.every_n_years,
                    history=_history(wallet_card, credit, status.period_start, usage, txns),
                )
            )
        return CardCredits(user_card, card, engine.today, views)

    async def overview(self) -> tuple[date, list[OverviewItem]]:
        engine = await load_user_engine(self.session, self.user_id)
        items: list[OverviewItem] = []
        for wallet_card in engine.wallet:
            user_card, card = engine.rows[wallet_card.id]
            _, _, txns = engine.member_view(wallet_card)
            usage = engine.usage_for(wallet_card.id)
            for status in credit_statuses(wallet_card, engine.today, usage, txns):
                days = (status.period_end - engine.today).days
                items.append(
                    OverviewItem(
                        user_card=user_card,
                        card=card,
                        status=status,
                        days_until_reset=days,
                        resets_soon=status.left_cents > 0 and days <= RESETS_SOON_DAYS,
                    )
                )
        items.sort(key=lambda i: (i.status.period_end, -i.status.left_cents, i.status.name))
        return engine.today, items

    async def record_usage(
        self, user_card_id: UUID, key: str, period_start: date | None, used_cents: int
    ) -> CardCredits:
        """Set the cents used for one credit in one period (the current one by default)."""
        engine = await load_user_engine(self.session, self.user_id)
        wallet_card = engine.card(str(user_card_id))
        user_card, card = engine.rows[wallet_card.id]
        on = period_start or engine.today
        if on > engine.today:
            raise TrackerError(422, "That period hasn't started yet.")
        if on < wallet_card.opened_on:
            raise TrackerError(422, "That period is before you opened the card.")
        credit = _credit(wallet_card, key, on)
        if credit is None:
            raise TrackerError(404, "This card has no such credit for that period.")
        start, end = credit_period(credit, on, wallet_card.opened_on)
        if period_start is not None and period_start != start:
            raise TrackerError(
                422, f"Periods for this credit start on {start.isoformat()}; use that date."
            )
        if used_cents > credit.amount_cents:
            raise TrackerError(422, "Used can't be more than the credit's amount.")
        rows = [c for c in (await credit_rows(self.session, {card.id})).values() if c.key == key]
        row = await self.usage.find(user_card.id, [c.id for c in rows], start)
        if row is None:
            # The catalog row in effect for the period (the earliest for older periods).
            current = [c for c in rows if d.in_effect(c.valid_from, c.valid_to, start)]
            target = current[0] if current else min(rows, key=lambda c: c.valid_from)
            await self.usage.add(
                CreditUsage(
                    user_card_id=user_card.id,
                    card_credit_id=target.id,
                    period_start=start,
                    period_end=end,
                    amount_used_cents=used_cents,
                )
            )
        else:
            row.amount_used_cents = used_cents
            row.period_end = end
        await self.session.commit()
        return await self.card_credits(user_card_id)
