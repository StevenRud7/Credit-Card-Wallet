"""Column mixins shared by models."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from uuid import UUID

from sqlalchemy import CheckConstraint, ForeignKey, func
from sqlalchemy.orm import Mapped, declared_attr, mapped_column


def new_id() -> UUID:
    """Time-ordered UUIDv7 (stdlib since Python 3.14): index-friendly primary keys."""
    return uuid.uuid7()


class UUIDPrimaryKeyMixin:
    id: Mapped[UUID] = mapped_column(primary_key=True, default=new_id, sort_order=-100)


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), sort_order=100)
    updated_at: Mapped[datetime] = mapped_column(
        server_default=func.now(), onupdate=func.now(), sort_order=101
    )


class EffectiveDatedMixin:
    """Catalog rows that change over time (PROJECT_BRIEF.md Section 7).

    Changes NEVER overwrite a row: the old row gets `valid_to`, and a new row is added,
    so past transactions are scored with the rules in force on their date.
    `valid_to` is exclusive; NULL means "current".

    Every model using this mixin must include `valid_range_check()` in `__table_args__`
    (enforced by tests/db/test_models.py).
    """

    valid_from: Mapped[date]
    valid_to: Mapped[date | None]


def valid_range_check() -> CheckConstraint:
    return CheckConstraint("valid_to IS NULL OR valid_to > valid_from", name="valid_range")


class UserOwnedMixin(TimestampMixin):
    """Marks a table as user-owned.

    Every query against a user-owned table must filter by `user_id`. This is enforced
    at runtime by `app.db.user_scope_guard` and by going through
    `app.repositories.base.UserOwnedRepository`.
    """

    @declared_attr
    def user_id(cls) -> Mapped[UUID]:
        return mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, sort_order=-99)
