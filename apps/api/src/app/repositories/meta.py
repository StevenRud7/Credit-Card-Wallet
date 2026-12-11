"""Read-only access to catalog metadata (not user-owned)."""

from __future__ import annotations

from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.catalog.meta import DataAttribution


class AttributionRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list_all(self) -> Sequence[DataAttribution]:
        result = await self.session.execute(
            select(DataAttribution).order_by(DataAttribution.upstream_name)
        )
        return result.scalars().all()
