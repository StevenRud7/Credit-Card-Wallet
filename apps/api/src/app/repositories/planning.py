"""User-scoped repositories for planner data (credit profiles, applications)."""

from __future__ import annotations

from collections.abc import Sequence
from uuid import UUID

from app.models import ApplicationHistory, CreditProfile
from app.repositories.base import UserOwnedRepository


class CreditProfileRepository(UserOwnedRepository[CreditProfile]):
    model = CreditProfile

    async def for_member(self, member_id: UUID) -> CreditProfile | None:
        result = await self.session.execute(
            self._scoped().where(CreditProfile.member_id == member_id)
        )
        row: CreditProfile | None = result.scalar_one_or_none()
        return row


class ApplicationRepository(UserOwnedRepository[ApplicationHistory]):
    model = ApplicationHistory

    async def for_members(self, member_ids: Sequence[UUID]) -> Sequence[ApplicationHistory]:
        stmt = (
            self._scoped()
            .where(ApplicationHistory.member_id.in_(member_ids))
            .order_by(ApplicationHistory.applied_on.desc(), ApplicationHistory.id)
        )
        return (await self.session.execute(stmt)).scalars().all()
