"""Reminders for one user, notification preferences, and the daily jobs that turn due
reminders into in-app notices (PROJECT_BRIEF.md 4.4, 14; rules in domain/reminders.py).

Inputs come from the existing trackers, so reminders always agree with what the card
pages show: the sign-up bonus tracker's offer and live progress, the credits engine with
your recorded usage, the fee engine's next fee, and the rotating calendar with your
activations.

Preferences live in `user_settings.notification_prefs` as {kind: bool}; a kind that isn't
stored is on.

Notices: a reminder that is due today (domain `due`) becomes a `notifications` row with
the reminder's `dedupe_key`; the unique (user_id, dedupe_key) makes a second run a no-op.
"""

from __future__ import annotations

import logging
from collections import defaultdict
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.mixins import new_id
from app.db.user_scope_guard import SKIP_USER_SCOPE_CHECK
from app.domain import reminders as rules
from app.domain.reminders import ActivationWindow, BonusFact, CardFacts, CardRef, Reminder
from app.domain.reminders import ReminderKind as Kind
from app.models import Notification, RotatingCalendar, User, UserCard, UserSettings
from app.models.enums import UserCardStatus
from app.repositories.settings import UserSettingsRepository
from app.repositories.trackers import SignupBonusTrackerRepository
from app.services.bonus_tracker import tracked_progress
from app.services.recurring import user_today
from app.services.tracker_context import UserEngine, load_user_engine

log = logging.getLogger(__name__)

KINDS: tuple[Kind, ...] = tuple(Kind)
MAX_DAYS = 90


def preferences_from(stored: Mapping[str, Any] | None) -> dict[Kind, bool]:
    stored = stored or {}
    return {k: stored.get(k.value) is not False for k in KINDS}


async def _activation_windows(
    session: AsyncSession, card_ids: Iterable[UUID]
) -> dict[UUID, dict[tuple[int, int], ActivationWindow]]:
    ids = set(card_ids)
    out: dict[UUID, dict[tuple[int, int], ActivationWindow]] = defaultdict(dict)
    if not ids:
        return out
    for cal in (
        await session.execute(select(RotatingCalendar).where(RotatingCalendar.card_id.in_(ids)))
    ).scalars():
        out[cal.card_id][(cal.year, cal.quarter)] = ActivationWindow(
            starts_on=cal.activation_start, deadline_on=cal.activation_deadline
        )
    return out


async def card_facts(session: AsyncSession, user_id: UUID, engine: UserEngine) -> list[CardFacts]:
    """Every open card's reminder inputs, from the same engines the card pages use."""
    trackers = {
        t.user_card_id: t
        for t in await SignupBonusTrackerRepository(session, user_id).list(limit=1000)
    }
    windows = await _activation_windows(session, (card.id for _, card in engine.rows.values()))
    out: list[CardFacts] = []
    for wallet_card in engine.wallet:
        if not wallet_card.is_open_on(engine.today):
            continue
        user_card, card = engine.rows[wallet_card.id]
        _, _, txns = engine.member_view(wallet_card)
        bonus: BonusFact | None = None
        if wallet_card.opened_on <= engine.today:
            tracker = trackers.get(user_card.id)
            tracked = tracked_progress(engine, wallet_card, tracker)
            if tracked is not None:
                offer, progress = tracked
                bonus = BonusFact(
                    progress=progress,
                    started_on=offer.started_on,
                    received=tracker is not None and tracker.received_on is not None,
                )
        out.append(
            CardFacts(
                ref=CardRef(user_card_id=wallet_card.id, slug=card.slug, name=card.name),
                wallet_card=wallet_card,
                usage=engine.usage_for(wallet_card.id),
                transactions=tuple(txns),
                bonus=bonus,
                activation_windows=windows.get(card.id, {}),
            )
        )
    return out


@dataclass(frozen=True, slots=True)
class Upcoming:
    as_of: date
    days: int
    reminders: list[Reminder]


class ReminderService:
    def __init__(self, session: AsyncSession, user_id: UUID) -> None:
        self.session = session
        self.user_id = user_id
        self.settings = UserSettingsRepository(session, user_id)

    async def preferences(self) -> dict[Kind, bool]:
        row = await self.settings.get_or_create()
        await self.session.commit()
        return preferences_from(row.notification_prefs)

    async def set_preferences(self, changes: Mapping[Kind, bool]) -> dict[Kind, bool]:
        """Turn kinds on or off; kinds not mentioned keep their setting."""
        row = await self.settings.get_or_create()
        # Assign a new dict so the JSON column is marked changed.
        merged = {**(row.notification_prefs or {}), **{k.value: v for k, v in changes.items()}}
        row.notification_prefs = merged
        await self.session.commit()
        return preferences_from(merged)

    async def upcoming(self, days: int, today: date | None = None) -> Upcoming:
        """Reminders from today through `days` ahead, for the kinds you have on."""
        prefs = await self.preferences()
        engine = await load_user_engine(self.session, self.user_id, today=today)
        facts = await card_facts(self.session, self.user_id, engine)
        found = [r for r in rules.upcoming(facts, engine.today, days) if prefs[r.kind]]
        return Upcoming(as_of=engine.today, days=days, reminders=found)


# ---- Daily jobs (cross-user, audited opt-out of the user-scope guard) ----


def notice_payload(reminder: Reminder) -> dict[str, Any]:
    return {
        "title": reminder.title,
        "summary": reminder.body,
        "href": reminder.href,
        "due_on": reminder.due_on.isoformat(),
        "card_slug": reminder.card.slug,
        "card_name": reminder.card.name,
    }


async def _candidates(
    session: AsyncSession, kind: Kind
) -> list[tuple[UUID, str, dict[str, Any] | None]]:
    """(user id, time zone, notification prefs) for every user holding an open card."""
    holders = select(UserCard.user_id).where(UserCard.status == UserCardStatus.OPEN).distinct()
    rows = await session.execute(
        select(User.id, User.timezone, UserSettings.notification_prefs)
        .outerjoin(UserSettings, UserSettings.user_id == User.id)
        .where(User.id.in_(holders))
        .order_by(User.id),
        execution_options={SKIP_USER_SCOPE_CHECK: True},
    )
    return [(uid, tz, prefs) for uid, tz, prefs in rows.all() if preferences_from(prefs)[kind]]


async def create_notices_for_user(
    session: AsyncSession, user_id: UUID, kinds: Iterable[Kind], today: date
) -> int:
    """Create today's notices of these kinds for one user. Returns how many were new."""
    wanted = set(kinds)
    engine = await load_user_engine(session, user_id, today=today)
    facts = await card_facts(session, user_id, engine)
    due = [r for r in rules.due(facts, today) if r.kind in wanted]
    if not due:
        return 0
    result = await session.execute(
        insert(Notification)
        .values(
            [
                {
                    "id": new_id(),
                    "user_id": user_id,
                    "kind": r.kind.value,
                    "dedupe_key": r.dedupe_key,
                    "payload": notice_payload(r),
                }
                for r in due
            ]
        )
        .on_conflict_do_nothing(index_elements=["user_id", "dedupe_key"])
        .returning(Notification.id)
    )
    created = len(result.scalars().all())
    await session.commit()
    return created


async def create_due_notices(
    session: AsyncSession, kind: Kind, now: datetime | None = None
) -> dict[str, int]:
    """The daily job body for one kind: today's due reminders become notices, in each
    user's own time zone. Idempotent (dedupe keys). Logs counts only."""
    moment = now or datetime.now(UTC)
    users, created, failed = 0, 0, 0
    for user_id, timezone, _ in await _candidates(session, kind):
        users += 1
        try:
            created += await create_notices_for_user(
                session, user_id, [kind], user_today(timezone, moment)
            )
        except Exception:
            # One user's bad data mustn't stop everyone's reminders; no ids in the log.
            await session.rollback()
            failed += 1
            log.exception("reminders: %s failed for one user", kind.value)
    log.info(
        "reminders: %s checked %s user(s), created %s notice(s), %s failed",
        kind.value,
        users,
        created,
        failed,
    )
    return {"users": users, "created": created, "failed": failed}
