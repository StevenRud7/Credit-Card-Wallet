"""The user's own settings row (one per user)."""

from __future__ import annotations

from app.models import UserSettings
from app.repositories.base import UserOwnedRepository


class UserSettingsRepository(UserOwnedRepository[UserSettings]):
    model = UserSettings

    async def get_or_create(self) -> UserSettings:
        """The user's settings; older accounts may predate the row, so create it."""
        result = await self.session.execute(self._scoped())
        row: UserSettings | None = result.scalar_one_or_none()
        if row is None:
            row = await self.add(UserSettings())
        return row
