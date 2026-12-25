"""Spending: transactions, recurring bills, quick-add presets, import batches."""

from __future__ import annotations

from datetime import date
from uuid import UUID

from sqlalchemy import CheckConstraint, ForeignKey, Index, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.db.mixins import UserOwnedMixin, UUIDPrimaryKeyMixin
from app.db.types import Cents, str_enum
from app.models.enums import CategorySource, RecurringFrequency, TransactionSource
from app.models.user._refs import owned_ref, owned_target


class ImportBatch(UUIDPrimaryKeyMixin, UserOwnedMixin, Base):
    """Metadata of a CSV import. The raw file is NEVER uploaded or stored."""

    __tablename__ = "import_batches"

    row_count: Mapped[int]
    source_label: Mapped[str | None] = mapped_column(String(100))

    __table_args__ = (owned_target("import_batches"),)


class RecurringExpense(UUIDPrimaryKeyMixin, UserOwnedMixin, Base):
    """A bill/subscription that logs itself (`materialize_recurring_expenses` job)."""

    __tablename__ = "recurring_expenses"

    member_id: Mapped[UUID] = mapped_column(index=True)
    user_card_id: Mapped[UUID | None]
    merchant_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("merchants.id", ondelete="SET NULL")
    )
    merchant_text: Mapped[str] = mapped_column(String(200))
    category_id: Mapped[UUID] = mapped_column(ForeignKey("categories.id", ondelete="RESTRICT"))
    amount_cents: Mapped[Cents]
    frequency: Mapped[RecurringFrequency] = mapped_column(str_enum(RecurringFrequency))
    day_of_month: Mapped[int | None]
    anchor_date: Mapped[date]
    next_run_on: Mapped[date]
    active: Mapped[bool] = mapped_column(default=True)

    __table_args__ = (
        owned_target("recurring_expenses"),
        *owned_ref("recurring_expenses", "member_id", "household_members", on_delete="CASCADE"),
        *owned_ref("recurring_expenses", "user_card_id", "user_cards", on_delete="SET NULL"),
        CheckConstraint("amount_cents > 0", name="amount_positive"),
        CheckConstraint(
            "day_of_month IS NULL OR day_of_month BETWEEN 1 AND 31", name="day_of_month_range"
        ),
        Index(
            "ix_recurring_expenses_due",
            "next_run_on",
            postgresql_where=text("active"),
        ),
    )


class Transaction(UUIDPrimaryKeyMixin, UserOwnedMixin, Base):
    """One spend (or refund, when negative). Only date, merchant, amount, category, card."""

    __tablename__ = "transactions"

    member_id: Mapped[UUID] = mapped_column(index=True)
    # NULL = "unknown card".
    user_card_id: Mapped[UUID | None]
    occurred_on: Mapped[date]
    # Negative amounts are refunds (they reverse earnings).
    amount_cents: Mapped[Cents]
    merchant_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("merchants.id", ondelete="SET NULL")
    )
    merchant_text: Mapped[str] = mapped_column(String(200))
    category_id: Mapped[UUID] = mapped_column(ForeignKey("categories.id", ondelete="RESTRICT"))
    category_source: Mapped[CategorySource] = mapped_column(str_enum(CategorySource))
    source: Mapped[TransactionSource] = mapped_column(str_enum(TransactionSource))
    recurring_id: Mapped[UUID | None]
    # Which period a recurring bill materialized for (idempotency key with recurring_id).
    recurring_period: Mapped[date | None]
    import_batch_id: Mapped[UUID | None]
    note: Mapped[str | None] = mapped_column(Text)
    # Booked through the card issuer's travel portal (portal-only rates apply).
    via_portal: Mapped[bool] = mapped_column(default=False, server_default=text("false"))
    # Paid with Apple Pay: True/False, or None = the card's own setting (pays_with_apple_pay).
    paid_with_apple_pay: Mapped[bool | None]

    __table_args__ = (
        *owned_ref("transactions", "member_id", "household_members", on_delete="CASCADE"),
        *owned_ref("transactions", "user_card_id", "user_cards", on_delete="SET NULL"),
        *owned_ref("transactions", "recurring_id", "recurring_expenses", on_delete="SET NULL"),
        *owned_ref("transactions", "import_batch_id", "import_batches", on_delete="SET NULL"),
        CheckConstraint("amount_cents <> 0", name="amount_non_zero"),
        Index("ix_transactions_user_occurred", "user_id", "occurred_on"),
        # A recurring bill can log at most once per period, even if the job runs twice.
        Index(
            "uq_transactions_recurring_period",
            "recurring_id",
            "recurring_period",
            unique=True,
            postgresql_where=text("recurring_id IS NOT NULL"),
        ),
    )


class QuickAddPreset(UUIDPrimaryKeyMixin, UserOwnedMixin, Base):
    __tablename__ = "quick_add_presets"

    merchant_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("merchants.id", ondelete="SET NULL")
    )
    merchant_text: Mapped[str] = mapped_column(String(200))
    category_id: Mapped[UUID] = mapped_column(ForeignKey("categories.id", ondelete="RESTRICT"))
    default_user_card_id: Mapped[UUID | None]
    default_amount_cents: Mapped[Cents | None]

    __table_args__ = (
        *owned_ref("quick_add_presets", "default_user_card_id", "user_cards", on_delete="SET NULL"),
    )
