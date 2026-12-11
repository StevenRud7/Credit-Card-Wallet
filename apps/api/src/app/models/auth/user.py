from __future__ import annotations

from datetime import datetime
from enum import StrEnum

from sqlalchemy import Enum, Index, String, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.db.mixins import TimestampMixin, UUIDPrimaryKeyMixin


class UserStatus(StrEnum):
    ACTIVE = "active"
    DELETED_PENDING = "deleted_pending"


class User(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """An account. Holds NO email: emails live encrypted in `user_emails`."""

    __tablename__ = "users"

    display_name: Mapped[str] = mapped_column(String(100))
    timezone: Mapped[str] = mapped_column(String(64), default="UTC")
    is_admin: Mapped[bool] = mapped_column(default=False, server_default=text("false"))
    is_dev_local_user: Mapped[bool] = mapped_column(default=False, server_default=text("false"))
    email_verified_at: Mapped[datetime | None]
    status: Mapped[UserStatus] = mapped_column(
        Enum(
            UserStatus, native_enum=False, length=32, values_callable=lambda e: [m.value for m in e]
        ),
        default=UserStatus.ACTIVE,
    )

    __table_args__ = (
        # At most one seeded dev-local user.
        Index(
            "uq_users_single_dev_local",
            "is_dev_local_user",
            unique=True,
            postgresql_where=text("is_dev_local_user"),
            sqlite_where=text("is_dev_local_user"),
        ),
    )
