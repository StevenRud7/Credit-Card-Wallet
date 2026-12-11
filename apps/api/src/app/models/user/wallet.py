"""Household members, wallet cards, and per-card user state (PROJECT_BRIEF.md 7.3)."""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from uuid import UUID

from sqlalchemy import CheckConstraint, ForeignKey, Index, String, Text, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.db.mixins import (
    EffectiveDatedMixin,
    UserOwnedMixin,
    UUIDPrimaryKeyMixin,
    valid_range_check,
)
from app.db.types import Cents, str_enum
from app.models.enums import BonusTrackerStatus, UserCardStatus
from app.models.user._refs import owned_ref, owned_target


class HouseholdMember(UUIDPrimaryKeyMixin, UserOwnedMixin, Base):
    """A profile inside one account (e.g. a partner). Not a separate login."""

    __tablename__ = "household_members"

    name: Mapped[str] = mapped_column(String(100))
    is_primary: Mapped[bool] = mapped_column(default=False)

    __table_args__ = (
        owned_target("household_members"),
        # Exactly one primary member per user (created automatically).
        Index(
            "uq_household_members_one_primary",
            "user_id",
            unique=True,
            postgresql_where=text("is_primary"),
        ),
    )


class UserCard(UUIDPrimaryKeyMixin, UserOwnedMixin, Base):
    """A card a user holds. PRODUCT ONLY: there are no account/card numbers anywhere."""

    __tablename__ = "user_cards"

    member_id: Mapped[UUID] = mapped_column(index=True)
    card_id: Mapped[UUID] = mapped_column(ForeignKey("cards.id", ondelete="RESTRICT"), index=True)
    opened_on: Mapped[date]
    closed_on: Mapped[date | None]
    status: Mapped[UserCardStatus] = mapped_column(
        str_enum(UserCardStatus), default=UserCardStatus.OPEN
    )
    product_changed_from_user_card_id: Mapped[UUID | None]
    nickname: Mapped[str | None] = mapped_column(String(100))
    notes: Mapped[str | None] = mapped_column(Text)
    # Editable for authorized-user cards that issuers may not count.
    counts_toward_524: Mapped[bool] = mapped_column(default=True)

    __table_args__ = (
        owned_target("user_cards"),
        *owned_ref("user_cards", "member_id", "household_members", on_delete="CASCADE"),
        *owned_ref(
            "user_cards", "product_changed_from_user_card_id", "user_cards", on_delete="SET NULL"
        ),
        CheckConstraint("closed_on IS NULL OR closed_on >= opened_on", name="closed_after_open"),
    )


class UserProgramValuation(UUIDPrimaryKeyMixin, UserOwnedMixin, Base):
    """User override of a program's cents-per-point value."""

    __tablename__ = "user_program_valuations"

    program_id: Mapped[UUID] = mapped_column(ForeignKey("reward_programs.id", ondelete="CASCADE"))
    cpp: Mapped[Decimal]

    __table_args__ = (
        UniqueConstraint("user_id", "program_id"),
        CheckConstraint("cpp >= 0", name="cpp_non_negative"),
    )


class RotatingActivation(UUIDPrimaryKeyMixin, UserOwnedMixin, Base):
    __tablename__ = "rotating_activations"

    user_card_id: Mapped[UUID] = mapped_column(index=True)
    year: Mapped[int]
    quarter: Mapped[int]
    activated_on: Mapped[date]

    __table_args__ = (
        *owned_ref("rotating_activations", "user_card_id", "user_cards", on_delete="CASCADE"),
        UniqueConstraint("user_card_id", "year", "quarter"),
        CheckConstraint("quarter BETWEEN 1 AND 4", name="quarter_range"),
    )


class ChoiceCategorySelection(UUIDPrimaryKeyMixin, UserOwnedMixin, EffectiveDatedMixin, Base):
    __tablename__ = "choice_category_selections"

    user_card_id: Mapped[UUID] = mapped_column(index=True)
    category_id: Mapped[UUID] = mapped_column(ForeignKey("categories.id", ondelete="RESTRICT"))

    __table_args__ = (
        valid_range_check(),
        *owned_ref("choice_category_selections", "user_card_id", "user_cards", on_delete="CASCADE"),
    )


class CreditUsage(UUIDPrimaryKeyMixin, UserOwnedMixin, Base):
    __tablename__ = "credit_usage"

    user_card_id: Mapped[UUID] = mapped_column(index=True)
    card_credit_id: Mapped[UUID] = mapped_column(ForeignKey("card_credits.id", ondelete="RESTRICT"))
    period_start: Mapped[date]
    period_end: Mapped[date]
    amount_used_cents: Mapped[Cents] = mapped_column(default=0)

    __table_args__ = (
        *owned_ref("credit_usage", "user_card_id", "user_cards", on_delete="CASCADE"),
        UniqueConstraint("user_card_id", "card_credit_id", "period_start"),
        CheckConstraint("period_end > period_start", name="period_order"),
        CheckConstraint("amount_used_cents >= 0", name="used_non_negative"),
    )


class SignupBonusTracker(UUIDPrimaryKeyMixin, UserOwnedMixin, Base):
    __tablename__ = "signup_bonus_trackers"

    user_card_id: Mapped[UUID] = mapped_column(index=True)
    signup_bonus_id: Mapped[UUID] = mapped_column(
        ForeignKey("signup_bonuses.id", ondelete="RESTRICT")
    )
    started_on: Mapped[date]
    deadline_on: Mapped[date]
    spend_counted_cents: Mapped[Cents] = mapped_column(default=0)
    status: Mapped[BonusTrackerStatus] = mapped_column(
        str_enum(BonusTrackerStatus), default=BonusTrackerStatus.IN_PROGRESS
    )

    __table_args__ = (
        *owned_ref("signup_bonus_trackers", "user_card_id", "user_cards", on_delete="CASCADE"),
        CheckConstraint("deadline_on >= started_on", name="deadline_after_start"),
    )
