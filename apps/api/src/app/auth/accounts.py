"""`accounts` auth: opaque, hashed, revocable session tokens.

- Web: token in an HttpOnly, Secure, SameSite=Lax cookie (+ CSRF for state changes).
- Mobile: `Authorization: Bearer <token>` (stored in expo-secure-store).

The database only ever holds SHA-256(token). Session resolution is delegated to a
`SessionStore` so the storage can be swapped (e.g. for a managed auth provider).
The SQL-backed store and the register/login/logout endpoints land with the
`sessions` table (step 5) and Phase 1.
"""

from __future__ import annotations

from typing import Protocol

from sqlalchemy.ext.asyncio import AsyncSession
from starlette.requests import HTTPConnection

from app.auth.base import CurrentUser
from app.security.tokens import hash_token

SESSION_COOKIE = "rp_session"
# In production the cookie uses the __Host- prefix (Secure, no Domain, Path=/).
SESSION_COOKIE_SECURE = "__Host-rp_session"
_BEARER = "bearer "


class SessionStore(Protocol):
    async def resolve(self, session: AsyncSession, token_hash: bytes) -> CurrentUser | None:
        """Return the user for a live (unexpired, unrevoked) session, else None."""
        ...


def extract_token(connection: HTTPConnection) -> str | None:
    auth = connection.headers.get("authorization", "")
    if auth.lower().startswith(_BEARER):
        token = auth[len(_BEARER) :].strip()
        return token or None
    return connection.cookies.get(SESSION_COOKIE_SECURE) or connection.cookies.get(SESSION_COOKIE)


class AccountsAuthProvider:
    name = "accounts"

    def __init__(self, store: SessionStore) -> None:
        self.store = store

    async def authenticate(
        self, connection: HTTPConnection, session: AsyncSession
    ) -> CurrentUser | None:
        token = extract_token(connection)
        if not token:
            return None
        return await self.store.resolve(session, hash_token(token))
