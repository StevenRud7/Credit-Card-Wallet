"""Build the configured AuthProvider (and enforce the dev_local startup guard)."""

from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.accounts import AccountsAuthProvider
from app.auth.base import AuthProvider, CurrentUser
from app.auth.dev_local import DevLocalAuthProvider, assert_dev_local_allowed, warn_dev_local_active
from app.config import Settings


class _PendingSessionStore:
    """Placeholder until the SQL session store lands with the `sessions` table (step 5).

    Resolves nothing, so accounts mode currently treats every request as anonymous.
    """

    async def resolve(self, session: AsyncSession, token_hash: bytes) -> CurrentUser | None:
        return None


def build_auth_provider(settings: Settings) -> AuthProvider:
    assert_dev_local_allowed(settings)
    if settings.auth_mode == "dev_local":
        warn_dev_local_active()
        return DevLocalAuthProvider()
    return AccountsAuthProvider(store=_PendingSessionStore())
