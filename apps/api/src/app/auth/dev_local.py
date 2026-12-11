"""`dev_local` auth: every request is the seeded local development user.

Only for local development. It refuses to start when APP_ENV is staging or production
(`assert_dev_local_allowed`), and the server logs a loud warning whenever it is active.
"""

from __future__ import annotations

import logging

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.requests import HTTPConnection

from app.auth.base import CurrentUser
from app.config import Settings
from app.errors import ProblemError
from app.models.auth.user import User
from app.models.enums import UserStatus

logger = logging.getLogger(__name__)


class DevLocalNotAllowedError(RuntimeError):
    pass


def assert_dev_local_allowed(settings: Settings) -> None:
    if settings.auth_mode == "dev_local" and settings.is_production_like:
        raise DevLocalNotAllowedError(
            f"AUTH_MODE=dev_local is forbidden when APP_ENV={settings.app_env}. "
            "Set AUTH_MODE=accounts."
        )


def warn_dev_local_active() -> None:
    banner = "!" * 72
    logger.warning(
        "\n%s\n  AUTH_MODE=dev_local: EVERY request is signed in as the local dev user.\n"
        "  Never use this mode outside local development.\n%s",
        banner,
        banner,
    )


class DevLocalAuthProvider:
    name = "dev_local"

    def __init__(self) -> None:
        self._cached: CurrentUser | None = None

    async def authenticate(
        self, connection: HTTPConnection, session: AsyncSession
    ) -> CurrentUser | None:
        if self._cached is not None:
            return self._cached
        result = await session.execute(
            select(User).where(User.is_dev_local_user.is_(True), User.status == UserStatus.ACTIVE)
        )
        user = result.scalar_one_or_none()
        if user is None:
            raise ProblemError(
                503,
                "The local dev user has not been seeded. Run `pnpm db:migrate` "
                "then `pnpm db:seed`.",
                title="Dev user missing",
            )
        self._cached = CurrentUser(id=user.id, is_admin=user.is_admin, is_dev_local=True)
        return self._cached
