"""User-scoped repositories for a user's own reports and notices."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime
from uuid import UUID

from sqlalchemy import func, select, update

from app.models import DataReport, MerchantReport, Notification
from app.models.enums import ReportStatus
from app.repositories.base import UserOwnedRepository


class MerchantReportRepository(UserOwnedRepository[MerchantReport]):
    model = MerchantReport

    async def open_for(self, merchant_id: UUID, card_id: UUID) -> MerchantReport | None:
        """This user's open report for a merchant on a card (at most one exists)."""
        result = await self.session.execute(
            self._scoped().where(
                MerchantReport.merchant_id == merchant_id,
                MerchantReport.card_id == card_id,
                MerchantReport.status == ReportStatus.OPEN,
            )
        )
        row: MerchantReport | None = result.scalar_one_or_none()
        return row


class DataReportRepository(UserOwnedRepository[DataReport]):
    model = DataReport


class NotificationRepository(UserOwnedRepository[Notification]):
    model = Notification

    async def existing_keys(self, keys: Sequence[str]) -> set[str]:
        if not keys:
            return set()
        result = await self.session.execute(
            select(Notification.dedupe_key).where(
                Notification.user_id == self.user_id, Notification.dedupe_key.in_(keys)
            )
        )
        return {k for k in result.scalars() if k is not None}

    async def recent(self, kinds: Sequence[str], limit: int) -> Sequence[Notification]:
        result = await self.session.execute(
            self._scoped()
            .where(Notification.kind.in_(kinds))
            .order_by(Notification.created_at.desc(), Notification.id.desc())
            .limit(limit)
        )
        return result.scalars().all()

    async def unread_count(self, kinds: Sequence[str]) -> int:
        count = await self.session.scalar(
            select(func.count())
            .select_from(Notification)
            .where(
                Notification.user_id == self.user_id,
                Notification.kind.in_(kinds),
                Notification.read_at.is_(None),
            )
        )
        return int(count or 0)

    async def mark_read(
        self, kinds: Sequence[str], at: datetime, notice_id: UUID | None = None
    ) -> int:
        """Mark one notice (or all of these kinds) read. Returns how many changed."""
        stmt = (
            update(Notification)
            .where(
                Notification.user_id == self.user_id,
                Notification.kind.in_(kinds),
                Notification.read_at.is_(None),
            )
            .values(read_at=at)
            .execution_options(synchronize_session=False)
        )
        if notice_id is not None:
            stmt = stmt.where(Notification.id == notice_id)
        result = await self.session.execute(stmt)
        return int(getattr(result, "rowcount", 0) or 0)
