"""Sign-up bonus tracker (PROJECT_BRIEF.md 4.2, 8.9).

The offer is the catalog's public offer in effect when the card was opened, unless the
user saved a tracker with their own terms (a targeted offer): a minimum spend, a reward
(points in the bonus's program, else the card's, or cash), a start date (default: the
open date) and a deadline (the last qualifying day). The engine's `bonus_progress` gives
progress, required vs. average pace, the projection and on track / at risk. Marking the
bonus received keeps the tracker but shows it as received.

Saving a tracker stores the progress and status at that moment (`spend_counted_cents`,
`status`); the figures shown are always computed live from your spending.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import date, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain import types as d
from app.domain.signup_bonus import BonusProgress, BonusStatus, bonus_for, bonus_progress
from app.models import Card, SignupBonus, SignupBonusTracker, UserCard
from app.models.enums import BonusTrackerStatus
from app.repositories.trackers import SignupBonusTrackerRepository
from app.services.tracker_context import TrackerError, UserEngine, load_user_engine

# A deadline more than this far after the start is almost certainly a typo.
MAX_WINDOW_DAYS = 731

_STORED = {
    BonusStatus.MET: BonusTrackerStatus.MET,
    BonusStatus.MISSED: BonusTrackerStatus.MISSED,
    BonusStatus.ON_TRACK: BonusTrackerStatus.IN_PROGRESS,
    BonusStatus.AT_RISK: BonusTrackerStatus.IN_PROGRESS,
}


@dataclass(frozen=True, slots=True)
class Offer:
    min_spend_cents: int
    started_on: date
    deadline_on: date
    points: int | None
    cents: int | None
    program_slug: str | None
    # "catalog" or "yours" (any of your own terms).
    source: str
    # First-year rewards match (always the catalog's terms).
    match_multiplier: Decimal | None = None
    match_days: int | None = None


@dataclass(frozen=True, slots=True)
class BonusView:
    user_card: UserCard
    card: Card
    as_of: date
    tracker: SignupBonusTracker | None
    offer: Offer | None
    progress: BonusProgress | None
    program_name: str | None
    catalog_offer: Offer | None


def _catalog_offer(wallet_card: d.WalletCard) -> Offer | None:
    bonus = bonus_for(wallet_card)
    if bonus is None:
        return None
    return Offer(
        min_spend_cents=bonus.min_spend_cents,
        started_on=wallet_card.opened_on,
        deadline_on=wallet_card.opened_on + timedelta(days=bonus.window_days - 1),
        points=bonus.points,
        cents=bonus.cents,
        program_slug=bonus.program if bonus.points is not None else None,
        source="catalog",
        match_multiplier=bonus.match_multiplier,
        match_days=bonus.match_days,
    )


def _offer(wallet_card: d.WalletCard, tracker: SignupBonusTracker | None) -> Offer | None:
    catalog = _catalog_offer(wallet_card)
    if tracker is None:
        return catalog
    own_reward = tracker.reward_points is not None or tracker.reward_cents is not None
    points = tracker.reward_points if own_reward else (catalog.points if catalog else None)
    cents = tracker.reward_cents if own_reward else (catalog.cents if catalog else None)
    min_spend = (
        tracker.min_spend_cents
        if tracker.min_spend_cents is not None
        else (catalog.min_spend_cents if catalog else None)
    )
    match_multiplier = catalog.match_multiplier if catalog else None
    if min_spend is None or (points is None and cents is None and match_multiplier is None):
        return None
    program = None
    if points is not None:
        program = (catalog.program_slug if catalog else None) or wallet_card.card.program
    yours = (
        own_reward
        or tracker.min_spend_cents is not None
        or catalog is None
        or tracker.started_on != catalog.started_on
        or tracker.deadline_on != catalog.deadline_on
    )
    return Offer(
        min_spend_cents=min_spend,
        started_on=tracker.started_on,
        deadline_on=tracker.deadline_on,
        points=points,
        cents=cents,
        program_slug=program,
        source="yours" if yours else "catalog",
        match_multiplier=match_multiplier,
        match_days=catalog.match_days if catalog else None,
    )


def _progress(engine: UserEngine, wallet_card: d.WalletCard, offer: Offer) -> BonusProgress:
    mine, others, txns = engine.member_view(wallet_card)
    started = replace(wallet_card, opened_on=offer.started_on)
    bonus = d.SignupBonus(
        min_spend_cents=offer.min_spend_cents,
        window_days=(offer.deadline_on - offer.started_on).days + 1,
        points=offer.points,
        cents=offer.cents,
        program=offer.program_slug,
        match_multiplier=offer.match_multiplier,
        match_days=offer.match_days,
    )
    as_of = max(engine.today, offer.started_on)
    pool = [w for w in [*mine, *others] if w.id != wallet_card.id]
    return bonus_progress(started, txns, engine.ctx, as_of, bonus=bonus, wallet=pool)


def tracked_progress(
    engine: UserEngine, wallet_card: d.WalletCard, tracker: SignupBonusTracker | None
) -> tuple[Offer, BonusProgress] | None:
    """The card's offer (your tracker's terms, else the catalog's) and its live progress,
    exactly as the tracker shows them; None without an offer."""
    offer = _offer(wallet_card, tracker)
    if offer is None:
        return None
    return offer, _progress(engine, wallet_card, offer)


class BonusService:
    def __init__(self, session: AsyncSession, user_id: UUID) -> None:
        self.session = session
        self.user_id = user_id
        self.trackers = SignupBonusTrackerRepository(session, user_id)

    async def view(self, user_card_id: UUID) -> BonusView:
        engine = await load_user_engine(self.session, self.user_id)
        return await self._view(engine, user_card_id)

    async def _view(self, engine: UserEngine, user_card_id: UUID) -> BonusView:
        wallet_card = engine.card(str(user_card_id))
        user_card, card = engine.rows[wallet_card.id]
        tracker = await self.trackers.for_card(user_card.id)
        offer = _offer(wallet_card, tracker)
        progress = _progress(engine, wallet_card, offer) if offer is not None else None
        program_name = None
        if offer is not None and offer.program_slug in engine.ctx.programs:
            program_name = engine.ctx.programs[offer.program_slug].name
        return BonusView(
            user_card=user_card,
            card=card,
            as_of=engine.today,
            tracker=tracker,
            offer=offer,
            progress=progress,
            program_name=program_name,
            catalog_offer=_catalog_offer(wallet_card),
        )

    async def save(self, user_card_id: UUID, data: dict[str, Any]) -> BonusView:
        """Start or update the card's tracker. Omitted terms use the catalog offer's."""
        engine = await load_user_engine(self.session, self.user_id)
        wallet_card = engine.card(str(user_card_id))
        user_card, card = engine.rows[wallet_card.id]
        catalog = _catalog_offer(wallet_card)
        if data.get("reward_points") is not None and data.get("reward_cents") is not None:
            raise TrackerError(422, "Enter the bonus in points or in dollars, not both.")
        own_reward = data.get("reward_points") is not None or data.get("reward_cents") is not None
        if catalog is None and (data.get("min_spend_cents") is None or not own_reward):
            raise TrackerError(
                422,
                "We don't have a public offer for this card: enter your offer's minimum "
                "spend and bonus.",
            )
        started = data.get("started_on") or wallet_card.opened_on
        if started < wallet_card.opened_on:
            raise TrackerError(422, "The bonus can't start before you opened the card.")
        if started > engine.today:
            raise TrackerError(422, "The start date can't be in the future.")
        deadline = data.get("deadline_on")
        if deadline is None:
            if catalog is None:
                raise TrackerError(422, "Enter the last day to reach the minimum spend.")
            deadline = started + (catalog.deadline_on - catalog.started_on)
        if deadline < started:
            raise TrackerError(422, "The deadline must be on or after the start date.")
        if (deadline - started).days > MAX_WINDOW_DAYS:
            raise TrackerError(422, "The deadline is more than two years after the start.")
        received = data.get("received_on")
        if received is not None and (received < started or received > engine.today):
            raise TrackerError(422, "The received date must be between the start and today.")

        existing = await self.trackers.for_card(user_card.id)
        tracker = existing or SignupBonusTracker(user_card_id=user_card.id)
        tracker.signup_bonus_id = await self._catalog_bonus_id(card.id, wallet_card)
        tracker.started_on = started
        tracker.deadline_on = deadline
        tracker.min_spend_cents = data.get("min_spend_cents")
        tracker.reward_points = data.get("reward_points")
        tracker.reward_cents = data.get("reward_cents")
        tracker.received_on = received
        offer = _offer(wallet_card, tracker)
        if offer is not None:
            progress = _progress(engine, wallet_card, offer)
            tracker.spend_counted_cents = progress.progress_cents
            tracker.status = (
                BonusTrackerStatus.MET if received is not None else _STORED[progress.status]
            )
        if existing is None:
            await self.trackers.add(tracker)
        await self.session.commit()
        return await self._view(engine, user_card_id)

    async def remove(self, user_card_id: UUID) -> None:
        tracker = await self.trackers.for_card(user_card_id)
        if tracker is None:
            raise TrackerError(404, "This card has no sign-up bonus tracker.")
        await self.trackers.delete(tracker.id)
        await self.session.commit()

    async def _catalog_bonus_id(self, card_id: UUID, wallet_card: d.WalletCard) -> UUID | None:
        """The public catalog offer row in effect on the open date (as `bonus_for` picks)."""
        rows = (
            (
                await self.session.execute(
                    select(SignupBonus)
                    .where(SignupBonus.card_id == card_id, SignupBonus.is_public_offer.is_(True))
                    .order_by(SignupBonus.valid_from)
                )
            )
            .scalars()
            .all()
        )
        opened = wallet_card.opened_on
        for row in rows:
            if d.in_effect(row.valid_from, row.valid_to, opened):
                return row.id
        return rows[0].id if rows else None
