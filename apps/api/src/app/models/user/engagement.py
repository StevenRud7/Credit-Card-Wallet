"""Reports to moderators, notifications, monthly reports, achievements, settings."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

from sqlalchemy import CheckConstraint, ForeignKey, Index, String, Text, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.db.mixins import UserOwnedMixin, UUIDPrimaryKeyMixin
from app.db.types import str_enum
from app.models.enums import ReportStatus, Theme


class MerchantReport(UUIDPrimaryKeyMixin, UserOwnedMixin, Base):
    """ "Merchant X coded as Y on card Z" -> admin moderation queue."""

    __tablename__ = "merchant_reports"

    merchant_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("merchants.id", ondelete="SET NULL")
    )
    merchant_text: Mapped[str] = mapped_column(String(200))
    card_id: Mapped[UUID] = mapped_column(ForeignKey("cards.id", ondelete="CASCADE"))
    observed_category_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("categories.id", ondelete="SET NULL")
    )
    observed_multiplier: Mapped[Decimal | None]
    occurred_on: Mapped[date | None]
    note: Mapped[str | None] = mapped_column(Text)
    status: Mapped[ReportStatus] = mapped_column(str_enum(ReportStatus), default=ReportStatus.OPEN)
    moderator_notes: Mapped[str | None] = mapped_column(Text)
    resolved_at: Mapped[datetime | None]

    __table_args__ = (
        # One open report per user, merchant and card: reporting again updates it.
        Index(
            "uq_merchant_reports_open_per_user",
            "user_id",
            "merchant_id",
            "card_id",
            unique=True,
            postgresql_where=text("status = 'open'"),
            sqlite_where=text("status = 'open'"),
        ),
        Index("ix_merchant_reports_status_created", "status", "created_at"),
    )


class DataReport(UUIDPrimaryKeyMixin, UserOwnedMixin, Base):
    """ "This card's data looks outdated/incorrect" -> admin moderation queue."""

    __tablename__ = "data_reports"

    card_id: Mapped[UUID | None] = mapped_column(ForeignKey("cards.id", ondelete="CASCADE"))
    merchant_id: Mapped[UUID | None] = mapped_column(ForeignKey("merchants.id", ondelete="CASCADE"))
    field: Mapped[str | None] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text)
    # What the reporter thinks the value should be, and where they saw it (http/https only).
    suggested_value: Mapped[str | None] = mapped_column(String(500))
    source_url: Mapped[str | None] = mapped_column(String(500))
    status: Mapped[ReportStatus] = mapped_column(str_enum(ReportStatus), default=ReportStatus.OPEN)
    moderator_notes: Mapped[str | None] = mapped_column(Text)
    resolved_at: Mapped[datetime | None]

    __table_args__ = (
        CheckConstraint("(card_id IS NULL) <> (merchant_id IS NULL)", name="card_or_merchant"),
        Index("ix_data_reports_status_created", "status", "created_at"),
    )


class Notification(UUIDPrimaryKeyMixin, UserOwnedMixin, Base):
    __tablename__ = "notifications"

    kind: Mapped[str] = mapped_column(String(64))
    payload: Mapped[dict[str, Any]] = mapped_column(default=dict)
    read_at: Mapped[datetime | None]
    # Stops the same notice from being created twice (e.g. "changelog:<entry id>").
    dedupe_key: Mapped[str | None] = mapped_column(String(100))

    __table_args__ = (
        Index("ix_notifications_user_unread", "user_id", "read_at"),
        UniqueConstraint("user_id", "dedupe_key"),
    )


class MonthlyReport(UUIDPrimaryKeyMixin, UserOwnedMixin, Base):
    __tablename__ = "monthly_reports"

    # First day of the month the report covers.
    month: Mapped[date]
    computed: Mapped[dict[str, Any]] = mapped_column(default=dict)
    emailed_at: Mapped[datetime | None]

    __table_args__ = (UniqueConstraint("user_id", "month"),)


class Achievement(UUIDPrimaryKeyMixin, UserOwnedMixin, Base):
    __tablename__ = "achievements"

    key: Mapped[str] = mapped_column(String(100))
    earned_at: Mapped[datetime]

    __table_args__ = (UniqueConstraint("user_id", "key"),)


class UserSettings(UUIDPrimaryKeyMixin, UserOwnedMixin, Base):
    __tablename__ = "user_settings"

    theme: Mapped[Theme] = mapped_column(str_enum(Theme), default=Theme.SYSTEM)
    email_reports_enabled: Mapped[bool] = mapped_column(default=False)
    notification_prefs: Mapped[dict[str, Any]] = mapped_column(default=dict)

    __table_args__ = (UniqueConstraint("user_id"),)
