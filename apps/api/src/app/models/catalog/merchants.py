"""Merchant catalog and observed merchant coding."""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import CheckConstraint, ForeignKey, Index, String, Text, func, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.db.mixins import TimestampMixin, UUIDPrimaryKeyMixin
from app.db.types import str_enum, text_array
from app.models.enums import CodingStatus, MerchantConfidence


class Merchant(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "merchants"

    slug: Mapped[str] = mapped_column(String(150), unique=True)
    name: Mapped[str] = mapped_column(String(200))
    aliases: Mapped[list[str]] = mapped_column(text_array(), default=list)
    default_category_id: Mapped[UUID] = mapped_column(
        ForeignKey("categories.id", ondelete="RESTRICT")
    )
    confidence: Mapped[MerchantConfidence] = mapped_column(str_enum(MerchantConfidence))
    # Where the default category belief comes from (e.g. "curated", "user_reports").
    source: Mapped[str | None] = mapped_column(Text)


class MerchantCardCoding(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """How a merchant actually coded on a given card (or network), from moderated reports."""

    __tablename__ = "merchant_card_codings"

    merchant_id: Mapped[UUID] = mapped_column(
        ForeignKey("merchants.id", ondelete="CASCADE"), index=True
    )
    card_id: Mapped[UUID | None] = mapped_column(ForeignKey("cards.id", ondelete="CASCADE"))
    network_id: Mapped[UUID | None] = mapped_column(ForeignKey("networks.id", ondelete="CASCADE"))
    observed_category_id: Mapped[UUID] = mapped_column(
        ForeignKey("categories.id", ondelete="RESTRICT")
    )
    report_count: Mapped[int] = mapped_column(default=0)
    status: Mapped[CodingStatus] = mapped_column(
        str_enum(CodingStatus), default=CodingStatus.REPORTED
    )
    note: Mapped[str | None] = mapped_column(Text)

    __table_args__ = (
        CheckConstraint("(card_id IS NULL) <> (network_id IS NULL)", name="card_or_network"),
        CheckConstraint("report_count >= 0", name="report_count_non_negative"),
        # One row per merchant, card (or network) and observed category.
        Index(
            "uq_merchant_card_codings_card",
            "merchant_id",
            "card_id",
            "observed_category_id",
            unique=True,
            postgresql_where=text("card_id IS NOT NULL"),
            sqlite_where=text("card_id IS NOT NULL"),
        ),
        Index(
            "uq_merchant_card_codings_network",
            "merchant_id",
            "network_id",
            "observed_category_id",
            unique=True,
            postgresql_where=text("network_id IS NOT NULL"),
            sqlite_where=text("network_id IS NOT NULL"),
        ),
    )


# Case-insensitive prefix search for merchant autocomplete.
# (A pg_trgm index for fuzzy matching can be added in Phase 1 if needed.)
Index("ix_merchants_name_lower", func.lower(Merchant.name))
