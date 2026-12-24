"""Catalog reference data: issuers, networks, reward programs, categories."""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Any
from uuid import UUID

from sqlalchemy import ForeignKey, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, JSONType
from app.db.mixins import TimestampMixin, UUIDPrimaryKeyMixin
from app.db.types import str_enum
from app.models.enums import DataStatus, HouseholdSharingScope, ProgramKind


class Issuer(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "issuers"

    slug: Mapped[str] = mapped_column(String(100), unique=True)
    name: Mapped[str] = mapped_column(String(200))
    website: Mapped[str | None] = mapped_column(String(500))


class Network(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "networks"

    slug: Mapped[str] = mapped_column(String(100), unique=True)
    name: Mapped[str] = mapped_column(String(200))


class RewardProgram(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "reward_programs"

    slug: Mapped[str] = mapped_column(String(100), unique=True)
    name: Mapped[str] = mapped_column(String(200))
    kind: Mapped[ProgramKind] = mapped_column(str_enum(ProgramKind))
    # NULL for airline/hotel programs not owned by a card issuer.
    issuer_id: Mapped[UUID | None] = mapped_column(ForeignKey("issuers.id", ondelete="RESTRICT"))
    is_transferable: Mapped[bool] = mapped_column(default=False)
    # Default value of one point/mile, in cents (e.g. 1.25). Users can override per program.
    default_cpp: Mapped[Decimal]
    cpp_source: Mapped[str | None] = mapped_column(Text)
    cpp_updated_on: Mapped[date | None]
    data_status: Mapped[DataStatus] = mapped_column(
        str_enum(DataStatus), default=DataStatus.NEEDS_REVIEW
    )
    # Who points can be moved to besides your own accounts; NULL = not researched.
    # Household pooling applies when this is household/anyone and the move is fee-free.
    household_sharing_scope: Mapped[HouseholdSharingScope | None] = mapped_column(
        str_enum(HouseholdSharingScope)
    )
    # Details: {allowed, scope, fee_free, fee, max_recipients, annual_limit_points,
    # conditions, notes, effective_from, confidence, sources, last_reviewed_on}.
    household_sharing: Mapped[dict[str, Any] | None] = mapped_column(JSONType)


class Category(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "categories"

    slug: Mapped[str] = mapped_column(String(100), unique=True)
    name: Mapped[str] = mapped_column(String(200))
    parent_id: Mapped[UUID | None] = mapped_column(ForeignKey("categories.id", ondelete="RESTRICT"))
    description: Mapped[str | None] = mapped_column(Text)
    # False for bills usually paid by bank transfer, autopay or card number: Apple Pay-only
    # earn rules don't apply there (children inherit it).
    apple_pay_accepted: Mapped[bool] = mapped_column(default=True, server_default=text("true"))
