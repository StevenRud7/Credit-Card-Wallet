"""SQL-backed `SessionStore` for accounts mode (opaque tokens, stored hashed)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.base import CurrentUser
from app.models import AuthSession, User, UserStatus

# Avoid a write on every request: refresh last_used_at at most this often.
LAST_USED_RESOLUTION = timedelta(minutes=5)


class SqlSessionStore:
    async def resolve(self, session: AsyncSession, token_hash: bytes) -> CurrentUser | None:
        now = datetime.now(UTC)
        row = (
            await session.execute(
                select(AuthSession, User)
                .join(User, User.id == AuthSession.user_id)
                .where(
                    AuthSession.token_hash == token_hash,
                    AuthSession.revoked_at.is_(None),
                    AuthSession.expires_at > now,
                    User.status == UserStatus.ACTIVE,
                )
            )
        ).first()
        if row is None:
            return None
        auth_session, user = row
        if now - auth_session.last_used_at > LAST_USED_RESOLUTION:
            await session.execute(
                update(AuthSession)
                .where(AuthSession.id == auth_session.id)
                .values(last_used_at=now)
            )
            await session.commit()
        return CurrentUser(id=user.id, is_admin=user.is_admin)
