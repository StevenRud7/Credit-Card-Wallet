"""Planner inputs: credit profile, application history, planned cards (Phase 2 features)."""

from __future__ import annotations

from datetime import date
from uuid import UUID

from sqlalchemy import CheckConstraint, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.db.mixins import UserOwnedMixin, UUIDPrimaryKeyMixin
from app.db.types import str_enum
from app.models.enums import ApplicationResult, LoanType, PlannedCardStatus, ScoreRange
from app.models.user._refs import owned_ref


class CreditProfile(UUIDPrimaryKeyMixin, UserOwnedMixin, Base):
    """Per household member. The credit score is a RANGE, never an exact number."""

    __tablename__ = "credit_profiles"

    member_id: Mapped[UUID] = mapped_column(unique=True)
    score_range: Mapped[ScoreRange] = mapped_column(
        str_enum(ScoreRange), default=ScoreRange.UNKNOWN
    )
    recent_inquiries_6mo: Mapped[int | None]
    recent_inquiries_12mo: Mapped[int | None]
    upcoming_loan_type: Mapped[LoanType | None] = mapped_column(str_enum(LoanType))
    upcoming_loan_date: Mapped[date | None]
    pause_months_before_loan: Mapped[int] = mapped_column(default=6)
    max_new_cards_per_year: Mapped[int] = mapped_column(default=4)
    # Minimum days between applications (the planner's spacing).
    spacing_days: Mapped[int] = mapped_column(default=90)

    __table_args__ = (
        *owned_ref("credit_profiles", "member_id", "household_members", on_delete="CASCADE"),
        CheckConstraint("pause_months_before_loan >= 0", name="pause_non_negative"),
        CheckConstraint("pause_months_before_loan <= 24", name="pause_at_most_24"),
        CheckConstraint("max_new_cards_per_year BETWEEN 0 AND 24", name="max_new_cards_range"),
        CheckConstraint("spacing_days BETWEEN 0 AND 365", name="spacing_range"),
    )


class ApplicationHistory(UUIDPrimaryKeyMixin, UserOwnedMixin, Base):
    """Past applications/inquiries, used by velocity rules (e.g. Chase 5/24)."""

    __tablename__ = "application_history"

    member_id: Mapped[UUID] = mapped_column(index=True)
    card_id: Mapped[UUID | None] = mapped_column(ForeignKey("cards.id", ondelete="SET NULL"))
    # For cards not in our catalog.
    card_text: Mapped[str | None] = mapped_column(String(200))
    issuer_id: Mapped[UUID | None] = mapped_column(ForeignKey("issuers.id", ondelete="SET NULL"))
    applied_on: Mapped[date]
    result: Mapped[ApplicationResult] = mapped_column(str_enum(ApplicationResult))
    # When the card's sign-up bonus was paid (bonus cooldown rules count from it).
    bonus_received_on: Mapped[date | None]

    __table_args__ = (
        *owned_ref("application_history", "member_id", "household_members", on_delete="CASCADE"),
        CheckConstraint("card_id IS NOT NULL OR card_text IS NOT NULL", name="card_or_text"),
        CheckConstraint(
            "bonus_received_on IS NULL OR bonus_received_on >= applied_on",
            name="bonus_after_applying",
        ),
    )


class PlannedCard(UUIDPrimaryKeyMixin, UserOwnedMixin, Base):
    __tablename__ = "planned_cards"

    member_id: Mapped[UUID] = mapped_column(index=True)
    card_id: Mapped[UUID] = mapped_column(ForeignKey("cards.id", ondelete="CASCADE"))
    # First day of the target month.
    target_month: Mapped[date]
    reason: Mapped[str | None] = mapped_column(Text)
    status: Mapped[PlannedCardStatus] = mapped_column(
        str_enum(PlannedCardStatus), default=PlannedCardStatus.PLANNED
    )

    __table_args__ = (
        *owned_ref("planned_cards", "member_id", "household_members", on_delete="CASCADE"),
        UniqueConstraint("member_id", "card_id", "target_month"),
    )
