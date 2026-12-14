"""Recurring bills and subscriptions that log themselves (PROJECT_BRIEF.md 4.1, 14).

- A bill has a first charge date (`anchor_date`), a frequency and an amount. The daily job
  `materialize_recurring_expenses` logs every charge that has come due in the user's own
  time zone, catching up missed days, and NEVER logs the same period twice (unique index
  on (recurring_id, recurring_period) + INSERT ... ON CONFLICT DO NOTHING).
- Advice: when a bill sits on a card earning only its base rate and another open wallet
  card would earn more for it, the bill is flagged with that card and the yearly gain,
  computed by the real rewards engine.
"""

from __future__ import annotations

import logging
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.mixins import new_id
from app.db.user_scope_guard import SKIP_USER_SCOPE_CHECK
from app.domain.best_card import rank_cards
from app.domain.types import EarnMatchType, Spend
from app.models import Card, Category, Merchant, RecurringExpense, Transaction, User, UserCard
from app.models.enums import CategorySource, RecurringFrequency, TransactionSource
from app.services import schedule
from app.services.merchant_codings import confirmed_overrides, wallet_cards
from app.services.rewards import UserScore, score_user
from app.services.spending import SpendingError, SpendingService, clean_text

log = logging.getLogger(__name__)

MAX_BACKFILL = timedelta(days=731)  # first charge may be up to ~2 years back
MAX_RECURRING = 100


@dataclass(frozen=True, slots=True)
class Advice:
    better_user_card_id: str
    better_card_name: str
    current_cents_per_dollar: Decimal
    better_cents_per_dollar: Decimal
    yearly_gain_cents: int
    reason: str


@dataclass(frozen=True, slots=True)
class RecurringRow:
    bill: RecurringExpense
    category: Category
    merchant: Merchant | None
    user_card: UserCard | None
    card: Card | None
    advice: Advice | None


def user_today(timezone: str, now: datetime | None = None) -> date:
    moment = now or datetime.now(UTC)
    try:
        return moment.astimezone(ZoneInfo(timezone)).date()
    except ZoneInfoNotFoundError, ValueError:
        return moment.astimezone(UTC).date()


def _rate(cents_per_dollar: Decimal) -> str:
    return f"{cents_per_dollar.quantize(Decimal('0.1'))}¢ per dollar"


def advise(
    bill: RecurringExpense,
    spend: Spend,
    scored: UserScore,
    merchant_name: str | None = None,
    coded_as: Mapping[str, str] | None = None,
) -> Advice | None:
    """Flag a bill on a base-rate card (or no card) when a better open card exists.
    Cap usage so far counts: a card whose bonus cap is used up isn't suggested at its
    bonus rate. `coded_as` holds confirmed merchant codings (wallet card id -> category)."""
    rankings = rank_cards(
        spend, scored.wallet, scored.ctx, scored.ledger, category_overrides=coded_as
    )
    if not rankings:
        return None
    best = rankings[0]
    current = next((r for r in rankings if r.user_card_id == str(bill.user_card_id)), None)
    if current is not None:
        rule = current.result.top_rule
        on_base = rule is None or rule.match_type is EarnMatchType.BASE
        if not on_base or best.value_cents <= current.value_cents:
            return None
        gain_per_charge = best.value_cents - current.value_cents
        current_rate = current.cents_per_dollar
        rates = [r for r in best.reasons if not r.startswith("Confirmed coding")]
        why = rates[0] if rates else "a higher rate"
        if spend.merchant and merchant_name:
            # Engine labels use catalog slugs ("3x at netflix"); show the merchant's name.
            why = why.replace(f"at {spend.merchant}", f"at {merchant_name}")
        reason = (
            f"{current.card_name} earns only its base rate here; {best.card_name} earns "
            f"{_rate(best.cents_per_dollar)} ({why})."
        )
    else:
        if bill.user_card_id is not None:
            return None  # the bill's card isn't open on this date
        gain_per_charge = best.value_cents
        current_rate = Decimal(0)
        reason = f"No card set: {best.card_name} would earn {_rate(best.cents_per_dollar)}."
    per_year = schedule.PER_YEAR[RecurringFrequency(bill.frequency)]
    return Advice(
        better_user_card_id=best.user_card_id,
        better_card_name=best.card_name,
        current_cents_per_dollar=current_rate,
        better_cents_per_dollar=best.cents_per_dollar,
        yearly_gain_cents=int((gain_per_charge * per_year).to_integral_value()),
        reason=reason,
    )


class RecurringService:
    def __init__(self, session: AsyncSession, user_id: UUID) -> None:
        self.session = session
        self.user_id = user_id
        self.spending = SpendingService(session, user_id)

    async def today(self) -> date:
        user = await self.session.get(User, self.user_id)
        return user_today(user.timezone if user else "UTC")

    async def _get(self, bill_id: UUID) -> RecurringExpense:
        bill = (
            await self.session.execute(
                select(RecurringExpense).where(
                    RecurringExpense.user_id == self.user_id, RecurringExpense.id == bill_id
                )
            )
        ).scalar_one_or_none()
        if bill is None:
            raise SpendingError(404, "Recurring bill not found.")
        return bill

    async def list_bills(self) -> list[RecurringRow]:
        today = await self.today()
        rows = (
            await self.session.execute(
                select(RecurringExpense, Category, Merchant)
                .join(Category, RecurringExpense.category_id == Category.id)
                .outerjoin(Merchant, RecurringExpense.merchant_id == Merchant.id)
                .where(RecurringExpense.user_id == self.user_id)
                .order_by(RecurringExpense.active.desc(), RecurringExpense.next_run_on)
            )
        ).all()
        if not rows:
            return []
        scored = await score_user(self.session, self.user_id, today)
        user_cards = {
            uc.id: uc
            for uc in (
                await self.session.execute(select(UserCard).where(UserCard.user_id == self.user_id))
            ).scalars()
        }
        cards = {c.id: c for c in (await self.session.execute(select(Card))).scalars()}
        cat_slug = dict((await self.session.execute(select(Category.id, Category.slug))).all())
        held = await wallet_cards(self.session, self.user_id)
        coded: dict[UUID, dict[str, str]] = {}
        out = []
        for bill, category, merchant in rows:
            # Confirmed codings apply when the bill uses the merchant's own category.
            overrides: dict[str, str] = {}
            if merchant is not None and bill.category_id == merchant.default_category_id:
                if merchant.id not in coded:
                    coded[merchant.id] = await confirmed_overrides(self.session, merchant.id, held)
                overrides = coded[merchant.id]
            uc = user_cards.get(bill.user_card_id) if bill.user_card_id else None
            spend = Spend(
                occurred_on=today,
                amount_cents=bill.amount_cents,
                category=category.slug,
                merchant=merchant.slug if merchant else None,
                merchant_category=cat_slug.get(merchant.default_category_id) if merchant else None,
            )
            advice = (
                advise(bill, spend, scored, merchant.name if merchant else None, overrides)
                if bill.active
                else None
            )
            out.append(
                RecurringRow(
                    bill, category, merchant, uc, cards.get(uc.card_id) if uc else None, advice
                )
            )
        return out

    async def get(self, bill_id: UUID) -> RecurringRow:
        for row in await self.list_bills():
            if row.bill.id == bill_id:
                return row
        raise SpendingError(404, "Recurring bill not found.")

    async def _validate_schedule(self, anchor: date) -> None:
        today = await self.today()
        if anchor > today + timedelta(days=366):
            raise SpendingError(422, "The first charge date is too far in the future.")
        if anchor < today - MAX_BACKFILL:
            raise SpendingError(422, "The first charge date can be at most 2 years ago.")

    async def add(self, data: dict[str, Any]) -> RecurringRow:
        count = len(
            (
                await self.session.execute(
                    select(RecurringExpense.id).where(RecurringExpense.user_id == self.user_id)
                )
            ).all()
        )
        if count >= MAX_RECURRING:
            raise SpendingError(409, f"You can have up to {MAX_RECURRING} recurring bills.")
        frequency = RecurringFrequency(data["frequency"])
        anchor: date = data["anchor_date"]
        await self._validate_schedule(anchor)
        merchant, text = await self.spending.resolve_merchant(
            data.get("merchant_slug"), data.get("merchant_text")
        )
        category, _ = await self.spending.resolve_category(data.get("category_slug"), merchant)
        user_card = await self.spending.resolve_card(data.get("user_card_id"), None)
        bill = RecurringExpense(
            user_id=self.user_id,
            member_id=user_card.member_id if user_card else await self.spending.primary_member(),
            user_card_id=user_card.id if user_card else None,
            merchant_id=merchant.id if merchant else None,
            merchant_text=text,
            category_id=category.id,
            amount_cents=data["amount_cents"],
            frequency=frequency,
            day_of_month=anchor.day if frequency not in schedule.DAYS else None,
            anchor_date=anchor,
            next_run_on=anchor,
            active=True,
        )
        self.session.add(bill)
        await self.session.commit()
        # Log anything already due (incl. today) right away, not only at the next job run.
        await materialize_bill(self.session, bill, await self.today())
        return await self.get(bill.id)

    async def update(self, bill_id: UUID, changes: dict[str, Any]) -> RecurringRow:
        bill = await self._get(bill_id)
        today = await self.today()
        if "merchant_slug" in changes or "merchant_text" in changes:
            merchant, text = await self.spending.resolve_merchant(
                changes.get("merchant_slug"), changes.get("merchant_text")
            )
            bill.merchant_id, bill.merchant_text = (merchant.id if merchant else None), text
            changes.setdefault("category_slug", None)
        merchant = await self.session.get(Merchant, bill.merchant_id) if bill.merchant_id else None
        if "category_slug" in changes:
            category, _ = await self.spending.resolve_category(changes["category_slug"], merchant)
            bill.category_id = category.id
        if "user_card_id" in changes:
            user_card = await self.spending.resolve_card(changes["user_card_id"], None)
            bill.user_card_id = user_card.id if user_card else None
            if user_card:
                bill.member_id = user_card.member_id
        if changes.get("amount_cents"):
            bill.amount_cents = changes["amount_cents"]
        reschedule = any(changes.get(k) is not None for k in ("frequency", "anchor_date"))
        if reschedule:
            frequency = RecurringFrequency(changes.get("frequency") or bill.frequency)
            anchor = changes.get("anchor_date") or bill.anchor_date
            await self._validate_schedule(anchor)
            bill.frequency, bill.anchor_date = frequency, anchor
            bill.day_of_month = anchor.day if frequency not in schedule.DAYS else None
            # Never re-log the past: continue from today on the new schedule.
            bill.next_run_on = schedule.first_on_or_after(
                anchor, frequency, bill.day_of_month, today
            )
        if "active" in changes and changes["active"] is not None:
            resuming = changes["active"] and not bill.active
            bill.active = changes["active"]
            if resuming:
                # Resuming doesn't back-fill the paused period.
                bill.next_run_on = schedule.first_on_or_after(
                    bill.next_run_on, RecurringFrequency(bill.frequency), bill.day_of_month, today
                )
        clean_text(bill.merchant_text, "Merchant")
        await self.session.commit()
        await materialize_bill(self.session, bill, today)
        return await self.get(bill.id)

    async def remove(self, bill_id: UUID) -> None:
        bill = await self._get(bill_id)
        # Logged transactions stay (their recurring link is cleared by the FK).
        await self.session.delete(bill)
        await self.session.commit()


async def materialize_bill(session: AsyncSession, bill: RecurringExpense, today: date) -> int:
    """Log every due charge of one bill up to `today`. Idempotent. Returns rows inserted."""
    if not bill.active or bill.next_run_on > today:
        return 0
    frequency = RecurringFrequency(bill.frequency)
    due = schedule.occurrences(bill.next_run_on, frequency, bill.day_of_month, today)
    user_card = None
    if bill.user_card_id is not None:
        user_card = (
            await session.execute(
                select(UserCard).where(
                    UserCard.user_id == bill.user_id, UserCard.id == bill.user_card_id
                )
            )
        ).scalar_one_or_none()
    merchant_default = None
    if bill.merchant_id is not None:
        merchant = await session.get(Merchant, bill.merchant_id)
        merchant_default = merchant.default_category_id if merchant else None
    source = (
        CategorySource.MERCHANT if merchant_default == bill.category_id else CategorySource.USER
    )
    inserted = 0
    for on in due:
        open_card = (
            user_card is not None
            and user_card.opened_on <= on
            and (user_card.closed_on is None or on <= user_card.closed_on)
        )
        stmt = (
            insert(Transaction)
            .values(
                id=new_id(),
                user_id=bill.user_id,
                member_id=bill.member_id,
                # A closed (or not-yet-open) card can't be charged: log it as unknown card.
                user_card_id=user_card.id if open_card and user_card else None,
                occurred_on=on,
                amount_cents=bill.amount_cents,
                merchant_id=bill.merchant_id,
                merchant_text=bill.merchant_text,
                category_id=bill.category_id,
                category_source=source,
                source=TransactionSource.RECURRING,
                recurring_id=bill.id,
                recurring_period=on,
            )
            .on_conflict_do_nothing(
                index_elements=["recurring_id", "recurring_period"],
                index_where=Transaction.recurring_id.is_not(None),
            )
        )
        result = await session.execute(stmt)
        inserted += getattr(result, "rowcount", 0) or 0
    bill.next_run_on = (
        schedule.next_occurrence(due[-1], frequency, bill.day_of_month) if due else bill.next_run_on
    )
    await session.commit()
    return inserted


async def materialize_due(session: AsyncSession, now: datetime | None = None) -> dict[str, int]:
    """The daily job's body: every active bill whose next charge is due in its owner's
    time zone. Cross-user by design (audited opt-out of the user-scope guard)."""
    moment = now or datetime.now(UTC)
    # Time zones are at most ~14 h ahead of UTC.
    horizon = moment.date() + timedelta(days=1)
    rows = (
        await session.execute(
            select(RecurringExpense, User.timezone)
            .join(User, User.id == RecurringExpense.user_id)
            .where(RecurringExpense.active.is_(True), RecurringExpense.next_run_on <= horizon)
            .order_by(RecurringExpense.next_run_on),
            execution_options={SKIP_USER_SCOPE_CHECK: True},
        )
    ).all()
    bills, logged = 0, 0
    for bill, timezone in rows:
        n = await materialize_bill(session, bill, user_today(timezone, moment))
        bills += 1 if n else 0
        logged += n
    log.info("recurring: %s bill(s) logged %s charge(s)", bills, logged)
    return {"bills": bills, "charges": logged}
