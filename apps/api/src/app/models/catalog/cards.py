"""Card products and their effective-dated terms (PROJECT_BRIEF.md Section 7.1).

All rows are seeded from `card-data/` by `carddata seed` and are read-only to users.
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Any
from uuid import UUID

from sqlalchemy import CheckConstraint, ForeignKey, Index, String, Text, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, JSONType
from app.db.mixins import (
    EffectiveDatedMixin,
    TimestampMixin,
    UUIDPrimaryKeyMixin,
    valid_range_check,
)
from app.db.types import Bps, Cents, str_enum, uuid_array
from app.models.enums import (
    BaseOrBonus,
    CapPeriod,
    CardKind,
    CardStatus,
    ChangeFrequency,
    CreditFrequency,
    DataStatus,
    EarnMatchType,
    ProductChangeKind,
    ResetBasis,
    RuleConfidence,
    VerificationPriority,
)


def _card_fk() -> Mapped[UUID]:
    return mapped_column(ForeignKey("cards.id", ondelete="CASCADE"), index=True)


class Card(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """A card PRODUCT (e.g. "Amex Gold"). Never an account: no numbers of any kind."""

    __tablename__ = "cards"

    slug: Mapped[str] = mapped_column(String(150), unique=True)
    name: Mapped[str] = mapped_column(String(200))
    issuer_id: Mapped[UUID] = mapped_column(
        ForeignKey("issuers.id", ondelete="RESTRICT"), index=True
    )
    network_id: Mapped[UUID] = mapped_column(ForeignKey("networks.id", ondelete="RESTRICT"))
    program_id: Mapped[UUID] = mapped_column(ForeignKey("reward_programs.id", ondelete="RESTRICT"))
    card_kind: Mapped[CardKind] = mapped_column(str_enum(CardKind), default=CardKind.PERSONAL)
    status: Mapped[CardStatus] = mapped_column(str_enum(CardStatus), default=CardStatus.AVAILABLE)
    # Hex color for OUR generic card visual (never issuer art).
    color: Mapped[str] = mapped_column(String(7))
    # Issuer's public product page; plain URL, no tracking/affiliate parameters.
    public_url: Mapped[str | None] = mapped_column(String(500))
    data_status: Mapped[DataStatus] = mapped_column(str_enum(DataStatus), default=DataStatus.DRAFT)
    last_verified_on: Mapped[date | None]
    priority: Mapped[VerificationPriority] = mapped_column(
        str_enum(VerificationPriority), default=VerificationPriority.NORMAL
    )

    __table_args__ = (
        CheckConstraint("color ~ '^#[0-9A-Fa-f]{6}$'", name="color_hex"),
        CheckConstraint(
            "data_status <> 'verified' OR last_verified_on IS NOT NULL",
            name="verified_has_date",
        ),
    )


class CardFee(UUIDPrimaryKeyMixin, EffectiveDatedMixin, Base):
    __tablename__ = "card_fees"

    card_id: Mapped[UUID] = _card_fk()
    annual_fee_cents: Mapped[Cents]
    first_year_fee_cents: Mapped[Cents | None]
    fx_fee_bps: Mapped[Bps | None]

    __table_args__ = (
        valid_range_check(),
        CheckConstraint("annual_fee_cents >= 0", name="fee_non_negative"),
    )


class CapGroup(UUIDPrimaryKeyMixin, EffectiveDatedMixin, Base):
    """A spending cap; several earn rules may share one (e.g. a combined 5% cap)."""

    __tablename__ = "cap_groups"

    card_id: Mapped[UUID] = _card_fk()
    # Stable id from the card YAML (e.g. "five-pct-quarterly").
    key: Mapped[str] = mapped_column(String(100))
    cap_amount_cents: Mapped[Cents]
    period: Mapped[CapPeriod] = mapped_column(str_enum(CapPeriod))
    rate_after_cap: Mapped[Decimal]

    __table_args__ = (
        valid_range_check(),
        CheckConstraint("cap_amount_cents > 0", name="cap_positive"),
        CheckConstraint("rate_after_cap >= 0", name="rate_after_cap_non_negative"),
    )


class EarnRule(UUIDPrimaryKeyMixin, EffectiveDatedMixin, Base):
    __tablename__ = "earn_rules"

    card_id: Mapped[UUID] = _card_fk()
    base_or_bonus: Mapped[BaseOrBonus] = mapped_column(str_enum(BaseOrBonus))
    multiplier: Mapped[Decimal]
    match_type: Mapped[EarnMatchType] = mapped_column(str_enum(EarnMatchType))
    category_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("categories.id", ondelete="RESTRICT")
    )
    merchant_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("merchants.id", ondelete="RESTRICT")
    )
    cap_group_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("cap_groups.id", ondelete="RESTRICT")
    )
    requires_activation: Mapped[bool] = mapped_column(default=False)
    portal_only: Mapped[bool] = mapped_column(default=False)
    # Only when paying with Apple Pay; a user can switch these off per wallet card.
    apple_pay_only: Mapped[bool] = mapped_column(default=False, server_default=text("false"))
    notes: Mapped[str | None] = mapped_column(Text)
    # Only purchases of at least this size qualify (e.g. Peloton "over $150").
    min_transaction_cents: Mapped[Cents | None]
    # Only during the first N months after account opening (intro rates).
    intro_months: Mapped[int | None]
    # Spend-ratio tiers: [{"min_pct": "25", "multiplier": "0.5"}, ...] (e.g. Bilt housing,
    # set by the card's other spend in the cycle vs. the housing payment). Empty = none.
    ratio_tiers: Mapped[list[dict[str, str]]] = mapped_column(
        JSONType, default=list, server_default=text("'[]'")
    )

    __table_args__ = (
        valid_range_check(),
        CheckConstraint("multiplier >= 0", name="multiplier_non_negative"),
        CheckConstraint(
            "min_transaction_cents IS NULL OR min_transaction_cents > 0", name="min_positive"
        ),
        CheckConstraint("intro_months IS NULL OR intro_months > 0", name="intro_positive"),
        CheckConstraint(
            "match_type <> 'category' OR category_id IS NOT NULL", name="category_rule_has_category"
        ),
        CheckConstraint(
            "match_type <> 'merchant' OR merchant_id IS NOT NULL", name="merchant_rule_has_merchant"
        ),
    )


class CardCategoryExclusion(UUIDPrimaryKeyMixin, Base):
    """E.g. a card's "groceries" category excludes superstores and wholesale clubs."""

    __tablename__ = "card_category_exclusions"

    card_id: Mapped[UUID] = _card_fk()
    category_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("categories.id", ondelete="RESTRICT")
    )
    merchant_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("merchants.id", ondelete="RESTRICT")
    )
    note: Mapped[str | None] = mapped_column(Text)

    __table_args__ = (
        CheckConstraint(
            "(category_id IS NULL) <> (merchant_id IS NULL)", name="exactly_one_target"
        ),
    )


class RotatingCalendar(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "rotating_calendars"

    card_id: Mapped[UUID] = _card_fk()
    year: Mapped[int]
    quarter: Mapped[int]
    category_ids: Mapped[list[UUID]] = mapped_column(uuid_array(), default=list)
    merchant_ids: Mapped[list[UUID]] = mapped_column(uuid_array(), default=list)
    cap_group_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("cap_groups.id", ondelete="RESTRICT")
    )
    activation_start: Mapped[date | None]
    activation_deadline: Mapped[date | None]

    __table_args__ = (
        UniqueConstraint("card_id", "year", "quarter"),
        CheckConstraint("quarter BETWEEN 1 AND 4", name="quarter_range"),
    )


class ChoiceCategoryOption(UUIDPrimaryKeyMixin, Base):
    """ "Choose your category" cards: which categories may be chosen, and how often."""

    __tablename__ = "choice_category_options"

    card_id: Mapped[UUID] = _card_fk()
    category_ids: Mapped[list[UUID]] = mapped_column(uuid_array())
    change_frequency: Mapped[ChangeFrequency] = mapped_column(str_enum(ChangeFrequency))


class CardCredit(UUIDPrimaryKeyMixin, EffectiveDatedMixin, Base):
    """A statement credit / benefit (e.g. $10/month dining credit)."""

    __tablename__ = "card_credits"

    card_id: Mapped[UUID] = _card_fk()
    key: Mapped[str] = mapped_column(String(100))
    name: Mapped[str] = mapped_column(String(200))
    amount_cents: Mapped[Cents]
    frequency: Mapped[CreditFrequency] = mapped_column(str_enum(CreditFrequency))
    every_n_years: Mapped[int | None]
    reset_basis: Mapped[ResetBasis] = mapped_column(str_enum(ResetBasis))
    # Merchant names / category slugs / keywords used to suggest matching transactions.
    match_hints: Mapped[dict[str, Any]] = mapped_column(default=dict)
    enrollment_required: Mapped[bool] = mapped_column(default=False)
    # Earned only after spending this much on the card in a calendar year (e.g. United
    # Explorer's $100 TravelBank cash after $10,000).
    unlock_spend_cents: Mapped[Cents | None]

    __table_args__ = (
        valid_range_check(),
        CheckConstraint("amount_cents > 0", name="amount_positive"),
        CheckConstraint(
            "unlock_spend_cents IS NULL OR unlock_spend_cents > 0", name="unlock_positive"
        ),
        CheckConstraint(
            "frequency <> 'every_n_years' OR every_n_years >= 1", name="every_n_years_set"
        ),
    )


class SignupBonus(UUIDPrimaryKeyMixin, EffectiveDatedMixin, Base):
    __tablename__ = "signup_bonuses"

    card_id: Mapped[UUID] = _card_fk()
    # At most one of: points/miles in `program_id`, or a cash amount. Without either the
    # offer is a rewards match alone.
    reward_points: Mapped[int | None]
    reward_cents: Mapped[Cents | None]
    program_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("reward_programs.id", ondelete="RESTRICT")
    )
    min_spend_cents: Mapped[Cents]
    window_days: Mapped[int]
    # First-year rewards match (Discover's Cashback Match): multiplier x the rewards the
    # card earns in its first `match_days` days.
    match_multiplier: Mapped[Decimal | None]
    match_days: Mapped[int | None]
    extra_conditions: Mapped[dict[str, Any]] = mapped_column(default=dict)
    eligibility_notes: Mapped[str | None] = mapped_column(Text)
    is_public_offer: Mapped[bool] = mapped_column(default=True)

    __table_args__ = (
        valid_range_check(),
        CheckConstraint(
            "(reward_points IS NULL OR reward_cents IS NULL) AND (reward_points IS NOT NULL "
            "OR reward_cents IS NOT NULL OR match_multiplier IS NOT NULL)",
            name="one_reward",
        ),
        CheckConstraint(
            "(match_multiplier IS NULL) = (match_days IS NULL) AND "
            "(match_multiplier IS NULL OR (match_multiplier > 0 AND match_days > 0))",
            name="match_complete",
        ),
        CheckConstraint("reward_points IS NULL OR program_id IS NOT NULL", name="points_program"),
        CheckConstraint("window_days > 0", name="window_positive"),
    )


class TransferPartner(UUIDPrimaryKeyMixin, EffectiveDatedMixin, Base):
    __tablename__ = "transfer_partners"

    from_program_id: Mapped[UUID] = mapped_column(
        ForeignKey("reward_programs.id", ondelete="CASCADE"), index=True
    )
    to_program_id: Mapped[UUID] = mapped_column(
        ForeignKey("reward_programs.id", ondelete="CASCADE")
    )
    ratio_from: Mapped[int]
    ratio_to: Mapped[int]
    # This ratio applies only when the account holds one of these cards (e.g. Hyatt 1:1
    # with a Sapphire Reserve, 4:3 with a Sapphire Preferred). Empty = any eligible card.
    requires_any_card_ids: Mapped[list[UUID]] = mapped_column(
        uuid_array(), default=list, server_default=text("'{}'")
    )
    notes: Mapped[str | None] = mapped_column(Text)
    # Source page URLs (issuer pages first).
    sources: Mapped[list[str]] = mapped_column(JSONType, default=list, server_default=text("'[]'"))

    __table_args__ = (
        valid_range_check(),
        CheckConstraint("ratio_from > 0 AND ratio_to > 0", name="ratio_positive"),
    )


class PointPoolingRule(UUIDPrimaryKeyMixin, Base):
    """E.g. Freedom cash back becomes transferable UR points when the wallet has a Sapphire."""

    __tablename__ = "point_pooling_rules"

    card_id: Mapped[UUID] = _card_fk()
    pools_into_program_id: Mapped[UUID] = mapped_column(
        ForeignKey("reward_programs.id", ondelete="RESTRICT")
    )
    requires_any_card_ids: Mapped[list[UUID]] = mapped_column(uuid_array())
    # The issuer also lets these points move into a household member's account that holds
    # a qualifying card (e.g. Freedom points into a spouse's Sapphire).
    household: Mapped[bool] = mapped_column(default=False, server_default=text("false"))


class ProductChangePath(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "product_change_paths"

    from_card_id: Mapped[UUID] = mapped_column(
        ForeignKey("cards.id", ondelete="CASCADE"), index=True
    )
    to_card_id: Mapped[UUID] = mapped_column(ForeignKey("cards.id", ondelete="CASCADE"))
    notes: Mapped[str | None] = mapped_column(Text)
    kind: Mapped[ProductChangeKind | None] = mapped_column(str_enum(ProductChangeKind))
    confidence: Mapped[RuleConfidence | None] = mapped_column(str_enum(RuleConfidence))
    sources: Mapped[list[str]] = mapped_column(JSONType, default=list, server_default=text("'[]'"))

    __table_args__ = (
        UniqueConstraint("from_card_id", "to_card_id"),
        CheckConstraint("from_card_id <> to_card_id", name="different_cards"),
    )


# Lookups of "rules in force on date D" scan by card + validity window.
Index("ix_earn_rules_card_validity", EarnRule.card_id, EarnRule.valid_from, EarnRule.valid_to)
