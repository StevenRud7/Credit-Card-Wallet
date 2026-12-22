"""Upcoming reminders and notification preferences (PROJECT_BRIEF.md 4.4)."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query

from app.auth.dependencies import CurrentUserDep
from app.db.session import DbSession
from app.domain.reminders import Reminder, ReminderKind
from app.schemas.reminders import (
    NotificationPreferences,
    NotificationPreferencesUpdate,
    ReminderCard,
    ReminderOut,
    RemindersResponse,
)
from app.services.reminders import MAX_DAYS, ReminderService

router = APIRouter(tags=["reminders"])


def _reminder(r: Reminder) -> ReminderOut:
    return ReminderOut(
        kind=r.kind.value,
        dedupe_key=r.dedupe_key,
        due_on=r.due_on,
        notify_on=r.notify_on,
        title=r.title,
        body=r.body,
        href=r.href,
        card=ReminderCard(
            user_card_id=UUID(r.card.user_card_id), slug=r.card.slug, name=r.card.name
        ),
    )


def _prefs(prefs: dict[ReminderKind, bool]) -> NotificationPreferences:
    return NotificationPreferences.model_validate({k.value: v for k, v in prefs.items()})


@router.get("/reminders", operation_id="getReminders")
async def get_reminders(
    user: CurrentUserDep,
    session: DbSession,
    days: Annotated[int, Query(ge=1, le=MAX_DAYS)] = 30,
) -> RemindersResponse:
    """Your reminders due from today through `days` ahead, for the kinds you have on."""
    upcoming = await ReminderService(session, user.id).upcoming(days)
    return RemindersResponse(
        as_of=upcoming.as_of,
        days=upcoming.days,
        reminders=[_reminder(r) for r in upcoming.reminders],
    )


@router.get("/me/notification-preferences", operation_id="getNotificationPreferences", tags=["me"])
async def get_preferences(user: CurrentUserDep, session: DbSession) -> NotificationPreferences:
    return _prefs(await ReminderService(session, user.id).preferences())


@router.put("/me/notification-preferences", operation_id="setNotificationPreferences", tags=["me"])
async def set_preferences(
    body: NotificationPreferencesUpdate, user: CurrentUserDep, session: DbSession
) -> NotificationPreferences:
    """Turn reminder kinds on or off. Kinds you leave out keep their setting."""
    changes = {ReminderKind(k): v for k, v in body.model_dump(exclude_none=True).items()}
    return _prefs(await ReminderService(session, user.id).set_preferences(changes))
