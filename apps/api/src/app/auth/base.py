"""The authentication provider boundary.

Everything above this interface (routers, services) only ever sees `CurrentUser`.
Swapping `dev_local` <-> `accounts`, or later a managed auth provider or passkeys,
happens behind `AuthProvider` without touching the rest of the app.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession
from starlette.requests import HTTPConnection


@dataclass(frozen=True, slots=True)
class CurrentUser:
    id: UUID
    is_admin: bool = False
    is_dev_local: bool = False


class AuthProvider(Protocol):
    name: str

    async def authenticate(
        self, connection: HTTPConnection, session: AsyncSession
    ) -> CurrentUser | None:
        """Resolve the caller, or return None if unauthenticated."""
        ...
