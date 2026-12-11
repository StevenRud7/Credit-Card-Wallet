"""Column mixins shared by models."""

from __future__ import annotations

import uuid
from datetime import datetime
from uuid import UUID

from sqlalchemy import ForeignKey, func
from sqlalchemy.orm import Mapped, declared_attr, mapped_column


def new_id() -> UUID:
    """Time-ordered UUIDv7 (stdlib since Python 3.14): index-friendly primary keys."""
    return uuid.uuid7()


class UUIDPrimaryKeyMixin:
    id: Mapped[UUID] = mapped_column(primary_key=True, default=new_id)


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())


class UserOwnedMixin(TimestampMixin):
    """Marks a table as user-owned.

    Every query against a user-owned table must filter by `user_id`. This is enforced
    at runtime by `app.db.user_scope_guard` and by going through
    `app.repositories.base.UserOwnedRepository`.
    """

    @declared_attr
    def user_id(cls) -> Mapped[UUID]:
        return mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
