"""Account security tables (PROJECT_BRIEF.md Section 7.2 / 10).

These tables carry `user_id` but are NOT `UserOwnedMixin`: they are read only by the
auth layer, which looks rows up by token hash or email blind index *before* the caller's
identity is known. Nothing outside `app.auth` / `app.security` should query them.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import BigInteger, ForeignKey, Index, LargeBinary, String, Text, func, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.db.mixins import TimestampMixin, UserOwnedMixin, UUIDPrimaryKeyMixin
from app.db.types import str_enum
from app.models.enums import SessionClientKind, TokenPurpose


def _user_fk(*, unique: bool = False) -> Mapped[UUID]:
    return mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=not unique, unique=unique
    )


class UserEmail(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """A user's email, encrypted (AES-256-GCM envelope) + blind index. Never plain text."""

    __tablename__ = "user_emails"

    user_id: Mapped[UUID] = _user_fk(unique=True)
    email_ciphertext: Mapped[bytes] = mapped_column(LargeBinary)
    email_nonce: Mapped[bytes] = mapped_column(LargeBinary)
    # The per-record data key, wrapped by the master key of `email_key_version`.
    email_wrapped_key: Mapped[bytes] = mapped_column(LargeBinary)
    email_key_version: Mapped[int]
    # HMAC-SHA256(normalized email): lookups + uniqueness without the plain email.
    email_blind_index: Mapped[bytes] = mapped_column(LargeBinary, unique=True)


class PasswordCredential(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "password_credentials"

    user_id: Mapped[UUID] = _user_fk(unique=True)
    # argon2id PHC string (includes salt and parameters).
    password_hash: Mapped[str] = mapped_column(String(255))


class AuthSession(UUIDPrimaryKeyMixin, Base):
    """A login session. Only SHA-256(token) is stored; the token itself never is."""

    __tablename__ = "sessions"

    user_id: Mapped[UUID] = _user_fk()
    token_hash: Mapped[bytes] = mapped_column(LargeBinary, unique=True)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    last_used_at: Mapped[datetime] = mapped_column(server_default=func.now())
    expires_at: Mapped[datetime]
    revoked_at: Mapped[datetime | None]
    # Coarse description only (e.g. "Firefox on Windows"); never the raw User-Agent or IP.
    user_agent_summary: Mapped[str | None] = mapped_column(String(100))
    client_kind: Mapped[SessionClientKind] = mapped_column(str_enum(SessionClientKind))


class OneTimeToken(UUIDPrimaryKeyMixin, Base):
    """Single-use, short-lived tokens (email verification, password reset, email change)."""

    __tablename__ = "one_time_tokens"

    user_id: Mapped[UUID] = _user_fk()
    purpose: Mapped[TokenPurpose] = mapped_column(str_enum(TokenPurpose))
    token_hash: Mapped[bytes] = mapped_column(LargeBinary, unique=True)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    expires_at: Mapped[datetime]
    used_at: Mapped[datetime | None]


class MfaTotp(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Optional TOTP MFA. The secret uses the same envelope encryption as emails."""

    __tablename__ = "mfa_totp"

    user_id: Mapped[UUID] = _user_fk(unique=True)
    secret_ciphertext: Mapped[bytes] = mapped_column(LargeBinary)
    secret_nonce: Mapped[bytes] = mapped_column(LargeBinary)
    secret_wrapped_key: Mapped[bytes] = mapped_column(LargeBinary)
    secret_key_version: Mapped[int]
    # NULL while enrollment waits for its first code; set once a code confirms it.
    enabled_at: Mapped[datetime | None]
    # The last accepted time step (unix time // 30). A code is never accepted twice.
    last_used_step: Mapped[int | None] = mapped_column(BigInteger)


class MfaRecoveryCode(UUIDPrimaryKeyMixin, Base):
    """Single-use recovery codes for 2FA. Only SHA-256(code) is stored (80-bit codes)."""

    __tablename__ = "mfa_recovery_codes"

    user_id: Mapped[UUID] = _user_fk()
    code_hash: Mapped[bytes] = mapped_column(LargeBinary, unique=True)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    used_at: Mapped[datetime | None]


class AuditEvent(UUIDPrimaryKeyMixin, Base):
    """Security-relevant events. NO email or IP address is ever stored here."""

    __tablename__ = "audit_events"

    user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    event_type: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), index=True)
    # Minimal, non-personal metadata (e.g. {"client_kind": "web"}).
    event_metadata: Mapped[dict[str, Any]] = mapped_column(
        "metadata", default=dict, server_default=text("'{}'")
    )


class Entitlement(UUIDPrimaryKeyMixin, UserOwnedMixin, Base):
    """Feature flags per user. Everything is enabled by default for now (free first wave)."""

    __tablename__ = "entitlements"

    feature_key: Mapped[str] = mapped_column(String(100))
    source: Mapped[str] = mapped_column(String(50), default="default")
    expires_at: Mapped[datetime | None]
    notes: Mapped[str | None] = mapped_column(Text)


Index("uq_entitlements_user_feature", Entitlement.user_id, Entitlement.feature_key, unique=True)
