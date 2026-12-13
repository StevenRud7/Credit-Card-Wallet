"""Admin moderation queues and the read-only card-data review status (brief 4.7)."""

from __future__ import annotations

from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.catalog import CategoryRef
from app.schemas.reports import SLUG_PATTERN, NamedRef, ReportStatusValue

MODERATOR_NOTE_MAX = 1000

StatusFilter = Literal["open", "accepted", "rejected", "all"]


class ModerationNote(BaseModel):
    note: str | None = Field(default=None, max_length=MODERATOR_NOTE_MAX)


class MerchantReportQuery(BaseModel):
    model_config = {"extra": "forbid"}

    status: StatusFilter = "open"
    merchant: str | None = Field(default=None, max_length=150, pattern=SLUG_PATTERN)
    card: str | None = Field(default=None, max_length=150, pattern=SLUG_PATTERN)
    surfaced_only: bool = Field(
        default=False, description="Only reports whose group reached the report threshold."
    )
    limit: int = Field(default=50, ge=1, le=200)
    offset: int = Field(default=0, ge=0, le=100_000)


class AdminMerchantReport(BaseModel):
    id: UUID
    created_at: datetime
    merchant: NamedRef
    merchant_default_category: CategoryRef
    card: NamedRef
    network: NamedRef
    observed_category: CategoryRef | None
    observed_multiplier: str | None
    occurred_on: date | None
    note: str | None
    status: ReportStatusValue
    moderator_notes: str | None
    resolved_at: datetime | None
    similar_open_reports: int = Field(
        description="Open reports (from different people) for the same merchant, card and "
        "category, including this one."
    )
    surfaced: bool = Field(description="similar_open_reports reached the threshold.")
    confirmed_category: CategoryRef | None = Field(
        description="The currently confirmed coding for this merchant on this card, if any."
    )


class AdminMerchantReportsResponse(BaseModel):
    reports: list[AdminMerchantReport]
    total: int
    threshold: int


class AcceptMerchantReport(ModerationNote):
    scope: Literal["card", "network"] = Field(
        default="card",
        description="'network': the coding applies to every card on the report card's network.",
    )
    category: str | None = Field(
        default=None,
        max_length=100,
        pattern=SLUG_PATTERN,
        description="Override the reported category (defaults to the reported one).",
    )
    apply_to_similar: bool = Field(
        default=True,
        description="Also accept other open reports for the same merchant, card and category.",
    )


class RejectMerchantReport(ModerationNote):
    apply_to_similar: bool = Field(
        default=False,
        description="Also reject other open reports for the same merchant, card and category.",
    )


class AdminCoding(BaseModel):
    id: UUID
    merchant: NamedRef
    card: NamedRef | None
    network: NamedRef | None
    category: CategoryRef
    report_count: int
    status: Literal["reported", "confirmed", "rejected"]


class MerchantModerationResult(BaseModel):
    report: AdminMerchantReport
    resolved_reports: int = Field(description="Reports closed by this action (this one included).")
    coding: AdminCoding | None


class DataReportQuery(BaseModel):
    model_config = {"extra": "forbid"}

    status: StatusFilter = "open"
    entity_type: Literal["card", "merchant"] | None = None
    limit: int = Field(default=50, ge=1, le=200)
    offset: int = Field(default=0, ge=0, le=100_000)


class AdminDataReport(BaseModel):
    id: UUID
    created_at: datetime
    entity_type: Literal["card", "merchant"]
    entity: NamedRef
    field: str | None
    message: str
    suggested_value: str | None
    source_url: str | None
    status: ReportStatusValue = Field(
        description="'accepted' is shown as resolved and 'rejected' as dismissed."
    )
    moderator_notes: str | None
    resolved_at: datetime | None


class AdminDataReportsResponse(BaseModel):
    reports: list[AdminDataReport]
    total: int


class CardDataStatus(BaseModel):
    slug: str
    name: str
    issuer: str
    data_status: Literal["draft", "needs_review", "verified", "retired"]
    priority: Literal["top", "normal"]
    last_verified_on: date | None
    reverify_every_days: int = Field(description="7 for top-priority cards, 30 otherwise.")
    due_on: date | None = Field(description="When the card should be verified again.")
    days_overdue: int = Field(description="0 if not overdue.")
    stale: bool
    open_data_reports: int


class CardDataStatusResponse(BaseModel):
    as_of: date
    cards: list[CardDataStatus]
    stale_count: int
    note: str = Field(description="Card data is edited in YAML with the carddata CLI, not here.")
