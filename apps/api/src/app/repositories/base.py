"""Base repository for user-owned data.

A `UserOwnedRepository` cannot be constructed without a `user_id`, and every query it
builds starts from `_scoped()`, which applies `WHERE <table>.user_id = :user_id`.
Rows of another user are therefore indistinguishable from rows that don't exist
(callers turn `None` into 404, never 403).
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any, ClassVar
from uuid import UUID

from sqlalchemy import Select, delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.mixins import UserOwnedMixin


class UserOwnedRepository[ModelT: UserOwnedMixin]:
    """Subclasses set model to a mapped class with a UUID id and UserOwnedMixin."""

    model: ClassVar[type[Any]]

    def __init__(self, session: AsyncSession, user_id: UUID) -> None:
        if not isinstance(user_id, UUID):
            raise TypeError("UserOwnedRepository requires a UUID user_id")
        self.session = session
        self.user_id = user_id

    def _scoped(self) -> Select[ModelT]:
        return select(self.model).where(self.model.user_id == self.user_id)

    async def get(self, id_: UUID) -> ModelT | None:
        result = await self.session.execute(self._scoped().where(self.model.id == id_))
        row: ModelT | None = result.scalar_one_or_none()
        return row

    async def list(self, *, limit: int = 100, offset: int = 0) -> Sequence[ModelT]:
        stmt = self._scoped().order_by(self.model.id).limit(limit).offset(offset)
        result = await self.session.execute(stmt)
        return result.scalars().all()

    async def add(self, obj: ModelT) -> ModelT:
        # Ownership is always set by the repository, never trusted from input.
        obj.user_id = self.user_id
        self.session.add(obj)
        await self.session.flush()
        return obj

    async def delete(self, id_: UUID) -> bool:
        stmt = delete(self.model).where(self.model.user_id == self.user_id, self.model.id == id_)
        result = await self.session.execute(stmt)
        return bool(getattr(result, "rowcount", 0))
