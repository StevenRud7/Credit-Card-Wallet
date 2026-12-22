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
from app.db.types import Cents, str_enum, uuid_array
from app.models.enums import BonusTrackerStatus, CapPeriod, EarnMatchType, UserCardStatus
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
    # Whether the holder pays with Apple Pay (Apple Pay-only earn rules apply).
    pays_with_apple_pay: Mapped[bool] = mapped_column(default=True, server_default=text("true"))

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
    """One per wallet card. The offer is the catalog's (`signup_bonus_id`) unless the user
    entered their own (a targeted offer): `min_spend_cents` and one of `reward_points` /
    `reward_cents` override it, and `deadline_on` is always the last qualifying day."""

    __tablename__ = "signup_bonus_trackers"

    user_card_id: Mapped[UUID] = mapped_column(index=True)
    # NULL: no catalog offer (the user's own offer terms are used).
    signup_bonus_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("signup_bonuses.id", ondelete="SET NULL")
    )
    started_on: Mapped[date]
    deadline_on: Mapped[date]
    # Progress when the tracker was last saved (the live figure is computed).
    spend_counted_cents: Mapped[Cents] = mapped_column(default=0)
    status: Mapped[BonusTrackerStatus] = mapped_column(
        str_enum(BonusTrackerStatus), default=BonusTrackerStatus.IN_PROGRESS
    )
    # Targeted-offer overrides (NULL: the catalog offer's).
    min_spend_cents: Mapped[Cents | None]
    reward_points: Mapped[int | None]
    reward_cents: Mapped[Cents | None]
    # When the issuer paid the bonus (the user marks it received).
    received_on: Mapped[date | None]

    __table_args__ = (
        *owned_ref("signup_bonus_trackers", "user_card_id", "user_cards", on_delete="CASCADE"),
        UniqueConstraint("user_card_id"),
        CheckConstraint("deadline_on >= started_on", name="deadline_after_start"),
        CheckConstraint(
            "min_spend_cents IS NULL OR min_spend_cents >= 0", name="min_spend_non_negative"
        ),
        CheckConstraint("reward_points IS NULL OR reward_points > 0", name="points_positive"),
        CheckConstraint("reward_cents IS NULL OR reward_cents > 0", name="cents_positive"),
        CheckConstraint("reward_points IS NULL OR reward_cents IS NULL", name="points_or_cents"),
    )


# ---- Personal card edits: only ever applied to the user's own wallet card ----------------
# The shared catalog is never changed by a user. These rows adjust what the engine uses
# for ONE wallet card of ONE user (a missed bonus, a removed one, a new rotating quarter).


class UserEarnRule(UUIDPrimaryKeyMixin, UserOwnedMixin, Base):
    """An earn rule the user added to their own copy of a card."""

    __tablename__ = "user_earn_rules"

    user_card_id: Mapped[UUID] = mapped_column(index=True)
    match_type: Mapped[EarnMatchType] = mapped_column(str_enum(EarnMatchType))
    category_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("categories.id", ondelete="RESTRICT")
    )
    merchant_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("merchants.id", ondelete="RESTRICT")
    )
    multiplier: Mapped[Decimal]
    cap_amount_cents: Mapped[Cents | None]
    cap_period: Mapped[CapPeriod | None] = mapped_column(str_enum(CapPeriod))
    rate_after_cap: Mapped[Decimal | None]
    valid_from: Mapped[date | None]
    valid_to: Mapped[date | None]
    note: Mapped[str | None] = mapped_column(Text)

    __table_args__ = (
        *owned_ref("user_earn_rules", "user_card_id", "user_cards", on_delete="CASCADE"),
        CheckConstraint("multiplier >= 0 AND multiplier <= 100", name="multiplier_range"),
        CheckConstraint(
            "match_type IN ('base', 'category', 'merchant', 'portal')", name="match_type_allowed"
        ),
        CheckConstraint(
            "match_type <> 'category' OR category_id IS NOT NULL", name="category_rule_has_category"
        ),
        CheckConstraint(
            "match_type <> 'merchant' OR merchant_id IS NOT NULL", name="merchant_rule_has_merchant"
        ),
        CheckConstraint(
            "(cap_amount_cents IS NULL) = (cap_period IS NULL)", name="cap_amount_and_period"
        ),
        CheckConstraint("cap_amount_cents IS NULL OR cap_amount_cents > 0", name="cap_positive"),
        CheckConstraint(
            "valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from", name="valid_range"
        ),
    )


class UserHiddenEarnRule(UUIDPrimaryKeyMixin, UserOwnedMixin, Base):
    """A catalog earn rule the user says doesn't apply to their copy of the card."""

    __tablename__ = "user_hidden_earn_rules"

    user_card_id: Mapped[UUID] = mapped_column(index=True)
    earn_rule_id: Mapped[UUID] = mapped_column(ForeignKey("earn_rules.id", ondelete="CASCADE"))

    __table_args__ = (
        *owned_ref("user_hidden_earn_rules", "user_card_id", "user_cards", on_delete="CASCADE"),
        UniqueConstraint("user_card_id", "earn_rule_id"),
    )


class UserRotatingQuarter(UUIDPrimaryKeyMixin, UserOwnedMixin, Base):
    """The user's own rotating-category terms for a quarter (adds one, or replaces the
    catalog's for that quarter on their card)."""

    __tablename__ = "user_rotating_quarters"

    user_card_id: Mapped[UUID] = mapped_column(index=True)
    year: Mapped[int]
    quarter: Mapped[int]
    category_ids: Mapped[list[UUID]] = mapped_column(uuid_array(), default=list)
    merchant_ids: Mapped[list[UUID]] = mapped_column(uuid_array(), default=list)
    multiplier: Mapped[Decimal]
    # None: use the card's usual rotating cap (uncapped if the card has none).
    cap_amount_cents: Mapped[Cents | None]
    requires_activation: Mapped[bool] = mapped_column(default=True)
    note: Mapped[str | None] = mapped_column(Text)

    __table_args__ = (
        *owned_ref("user_rotating_quarters", "user_card_id", "user_cards", on_delete="CASCADE"),
        UniqueConstraint("user_card_id", "year", "quarter"),
        CheckConstraint("quarter BETWEEN 1 AND 4", name="quarter_range"),
        CheckConstraint("multiplier >= 0 AND multiplier <= 100", name="multiplier_range"),
        CheckConstraint("cap_amount_cents IS NULL OR cap_amount_cents > 0", name="cap_positive"),
    )
