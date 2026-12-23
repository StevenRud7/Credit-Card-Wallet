"""Community reports, merchant coding, the public data changelog and in-app notices."""

from __future__ import annotations

from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.catalog import CategoryRef

SLUG_PATTERN = r"^[a-z0-9][a-z0-9_-]*$"
MULTIPLIER_PATTERN = r"^\d{1,3}(\.\d{1,2})?$"

NOTE_MAX = 500
MESSAGE_MAX = 2000
SUGGESTED_MAX = 500
URL_MAX = 500
FIELD_MAX = 100

ReportStatusValue = Literal["open", "accepted", "rejected"]


class NamedRef(BaseModel):
    slug: str
    name: str


# ---- Merchant coding reports ----


class MerchantReportRequest(BaseModel):
    """How a purchase at a merchant actually coded on a card in your wallet."""

    merchant_slug: str = Field(min_length=1, max_length=150, pattern=SLUG_PATTERN)
    user_card_id: UUID = Field(description="A card in your wallet.")
    observed_category: str = Field(
        min_length=1,
        max_length=100,
        pattern=SLUG_PATTERN,
        description="Category slug the purchase earned as.",
    )
    observed_multiplier: str | None = Field(
        default=None,
        pattern=MULTIPLIER_PATTERN,
        description='Points per dollar you actually earned, e.g. "4" (optional).',
    )
    occurred_on: date | None = Field(default=None, description="When the purchase happened.")
    note: str | None = Field(default=None, max_length=NOTE_MAX)


class MerchantReportOut(BaseModel):
    id: UUID
    merchant: NamedRef
    card: NamedRef
    observed_category: CategoryRef | None
    observed_multiplier: str | None
    occurred_on: date | None
    note: str | None
    status: ReportStatusValue
    created_at: datetime
    updated_existing: bool = Field(
        description="True when this updated your earlier open report instead of adding one."
    )


# ---- Data reports ----


class DataReportRequest(BaseModel):
    """ "Report outdated or incorrect data" for a card or a merchant."""

    entity_type: Literal["card", "merchant"]
    entity_slug: str = Field(min_length=1, max_length=150, pattern=SLUG_PATTERN)
    field: str | None = Field(
        default=None, max_length=FIELD_MAX, description='What looks wrong, e.g. "annual fee".'
    )
    message: str = Field(min_length=1, max_length=MESSAGE_MAX)
    suggested_value: str | None = Field(default=None, max_length=SUGGESTED_MAX)
    source_url: str | None = Field(
        default=None, max_length=URL_MAX, description="Where you saw it (http or https)."
    )


class DataReportOut(BaseModel):
    id: UUID
    entity_type: Literal["card", "merchant"]
    entity: NamedRef
    field: str | None
    message: str
    suggested_value: str | None
    source_url: str | None
    status: ReportStatusValue
    created_at: datetime


# ---- Merchant belief (public) ----


class MerchantCoding(BaseModel):
    card: NamedRef | None = Field(description="Set for a per-card coding.")
    network: NamedRef | None = Field(description="Set for a coding that applies to a network.")
    category: CategoryRef
    report_count: int = Field(description="Accepted reports behind this coding.")
    confirmed_on: date


class MerchantDetail(BaseModel):
    slug: str
    name: str
    aliases: list[str]
    default_category: CategoryRef = Field(description="How we believe this merchant codes.")
    confidence: Literal["high", "medium", "low"]
    source: str | None = Field(description="Where that belief comes from.")
    codings: list[MerchantCoding] = Field(
        description="Confirmed codings on specific cards or networks, from moderated reports."
    )
    disclaimer: str


# ---- Changelog and notices ----


class ChangelogEntryOut(BaseModel):
    id: UUID
    changed_on: date
    card: NamedRef | None
    summary: str
    details: str | None


class ChangelogResponse(BaseModel):
    entries: list[ChangelogEntryOut]
    total: int
    disclaimer: str


NoticeKind = Literal[
    "card_data_change",
    "signup_bonus_deadline",
    "credit_reset",
    "annual_fee_upcoming",
    "rotating_activation",
]


class NoticeOut(BaseModel):
    id: UUID
    kind: NoticeKind = Field(
        description="card_data_change, or the reminder kind (see GET /reminders)."
    )
    card: NamedRef | None
    changed_on: date | None = Field(description="Card data changes: the day it changed.")
    summary: str
    created_at: datetime
    read_at: datetime | None
    title: str | None = Field(default=None, description="Reminders: a short headline.")
    href: str | None = Field(
        default=None, description="Reminders: where to act on it (a web route)."
    )
    due_on: date | None = Field(default=None, description="Reminders: the deadline.")


class NoticesResponse(BaseModel):
    unread_count: int
    notices: list[NoticeOut]


class NoticesReadResponse(BaseModel):
    unread_count: int
