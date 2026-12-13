"""Where catalog data came from, who verified it, and what changed."""

from __future__ import annotations

from datetime import date
from uuid import UUID

from sqlalchemy import ForeignKey, Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.db.mixins import TimestampMixin, UUIDPrimaryKeyMixin
from app.db.types import str_enum
from app.models.enums import DataSourceKind


class DataSource(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "data_sources"

    kind: Mapped[DataSourceKind] = mapped_column(str_enum(DataSourceKind))
    url: Mapped[str] = mapped_column(String(1000))
    title: Mapped[str | None] = mapped_column(String(300))
    retrieved_on: Mapped[date | None]


class FieldProvenance(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Field-level provenance, e.g. card X `fees[0].fx_fee_bps` <- opencard-db@<sha>."""

    __tablename__ = "field_provenance"

    entity_type: Mapped[str] = mapped_column(String(50))
    entity_id: Mapped[UUID]
    field: Mapped[str] = mapped_column(String(200))
    source_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("data_sources.id", ondelete="SET NULL")
    )
    upstream_commit_sha: Mapped[str | None] = mapped_column(String(64))
    verified_on: Mapped[date | None]
    verified_by: Mapped[str | None] = mapped_column(String(100))


class DataChangelog(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """User-facing data changelog ("Amex Gold dining rate changed on <date>")."""

    __tablename__ = "data_changelog"

    changed_on: Mapped[date]
    card_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("cards.id", ondelete="SET NULL"), index=True
    )
    summary: Mapped[str] = mapped_column(String(300))
    details: Mapped[str | None] = mapped_column(Text)
    # SHA-256 of (date, card slug, summary) from changelog.yaml: `carddata seed` loads
    # each entry exactly once. NULL only for rows that predate migration 0007.
    entry_key: Mapped[str | None] = mapped_column(String(64), unique=True)


Index("ix_field_provenance_entity", FieldProvenance.entity_type, FieldProvenance.entity_id)
