"""Reminders (scheduled on the phone as local notifications) and notification preferences."""

from __future__ import annotations

from datetime import date
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

ReminderKindValue = Literal[
    "signup_bonus_deadline", "credit_reset", "annual_fee_upcoming", "rotating_activation"
]


class ReminderCard(BaseModel):
    user_card_id: UUID
    slug: str
    name: str


class ReminderOut(BaseModel):
    kind: ReminderKindValue
    dedupe_key: str = Field(description="Stable id of this reminder step.")
    due_on: date = Field(description="The deadline the reminder is about.")
    notify_on: date = Field(description="The day to deliver it (the phone uses 9:00 local).")
    title: str
    body: str
    href: str = Field(description="Where to act on it (a web route; the app maps it).")
    card: ReminderCard


class RemindersResponse(BaseModel):
    as_of: date = Field(description="Today in your time zone.")
    days: int
    reminders: list[ReminderOut] = Field(description="Soonest first.")


class NotificationPreferences(BaseModel):
    """Which reminders you get (on the phone and in the app). All on by default."""

    signup_bonus_deadline: bool = Field(description="Sign-up bonus deadlines.")
    credit_reset: bool = Field(description="Statement credits about to reset unused.")
    annual_fee_upcoming: bool = Field(description="An annual fee coming up in 30 days.")
    rotating_activation: bool = Field(description="Rotating categories to activate.")


class NotificationPreferencesUpdate(BaseModel):
    """Only the kinds you send change."""

    signup_bonus_deadline: bool | None = None
    credit_reset: bool | None = None
    annual_fee_upcoming: bool | None = None
    rotating_activation: bool | None = None
