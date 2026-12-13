"""The signed-in user's own profile and data export (`/me`, PROJECT_BRIEF.md 10.2, 11)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

from sqlalchemy import Table, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import Base
from app.models import User, UserEmail, UserSettings
from app.security.email_crypto import EncryptedEmail
from app.security.keys import KeyProvider
from app.services.email_access import email_for_own_settings

# Authentication secrets are never exported (hashes, ciphertexts, tokens).
EXPORT_EXCLUDED_TABLES = frozenset(
    {
        "sessions",
        "one_time_tokens",
        "password_credentials",
        "user_emails",
        "mfa_totp",
        "mfa_recovery_codes",
    }
)
EXPORT_FORMAT_VERSION = 1


@dataclass(frozen=True, slots=True)
class Profile:
    user: User
    email: str | None
    settings: UserSettings


async def load_profile(
    session: AsyncSession, user_id: UUID, keys: KeyProvider | None
) -> Profile | None:
    user = await session.get(User, user_id)
    if user is None:
        return None
    row = (
        await session.execute(select(UserEmail).where(UserEmail.user_id == user_id))
    ).scalar_one_or_none()
    email = None
    if row is not None and keys is not None:
        # Purpose (b): the user's own settings view.
        email = email_for_own_settings(
            EncryptedEmail(
                ciphertext=row.email_ciphertext,
                nonce=row.email_nonce,
                wrapped_key=row.email_wrapped_key,
                key_version=row.email_key_version,
            ),
            owner_user_id=user_id,
            requesting_user_id=user_id,
            keys=keys,
        )
    settings = (
        await session.execute(select(UserSettings).where(UserSettings.user_id == user_id))
    ).scalar_one_or_none()
    if settings is None:
        # Older accounts may predate the settings row; create it on first read.
        settings = UserSettings(user_id=user_id)
        session.add(settings)
        await session.flush()
    return Profile(user=user, email=email, settings=settings)


def _jsonable(value: Any) -> Any:
    if isinstance(value, UUID | Decimal):
        return str(value)
    if isinstance(value, datetime | date):
        return value.isoformat()
    if isinstance(value, bytes):
        return None  # never export raw binary
    if isinstance(value, list):
        return [_jsonable(v) for v in value]
    if isinstance(value, dict):
        return {k: _jsonable(v) for k, v in value.items()}
    return value


def _user_tables() -> list[Table]:
    return [
        t
        for t in Base.metadata.sorted_tables
        if "user_id" in t.c and t.name not in EXPORT_EXCLUDED_TABLES
    ]


async def export_user_data(session: AsyncSession, profile: Profile) -> dict[str, Any]:
    """Everything stored about the user, as JSON: profile plus every user-owned table."""
    user = profile.user
    tables: dict[str, list[dict[str, Any]]] = {}
    for table in _user_tables():
        rows = (await session.execute(select(table).where(table.c.user_id == user.id))).all()
        if rows:
            tables[table.name] = [
                {k: _jsonable(v) for k, v in row._mapping.items()} for row in rows
            ]
    return {
        "format_version": EXPORT_FORMAT_VERSION,
        "exported_at": datetime.now(UTC).isoformat(),
        "profile": {
            "id": str(user.id),
            "display_name": user.display_name,
            "email": profile.email,
            "email_verified_at": _jsonable(user.email_verified_at),
            "timezone": user.timezone,
            "created_at": _jsonable(user.created_at),
        },
        "tables": tables,
    }
