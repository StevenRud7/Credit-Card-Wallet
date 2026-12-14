"""User-scoped repositories for trackers (credit usage, sign-up bonuses) and CSV imports."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import date
from uuid import UUID

from sqlalchemy import delete, func, select

from app.models import CreditUsage, ImportBatch, SignupBonusTracker, Transaction
from app.repositories.base import UserOwnedRepository


class CreditUsageRepository(UserOwnedRepository[CreditUsage]):
    model = CreditUsage

    async def for_cards(self, user_card_ids: Sequence[UUID]) -> Sequence[CreditUsage]:
        if not user_card_ids:
            return []
        result = await self.session.execute(
            self._scoped().where(CreditUsage.user_card_id.in_(user_card_ids))
        )
        return result.scalars().all()

    async def find(
        self, user_card_id: UUID, card_credit_ids: Sequence[UUID], period_start: date
    ) -> CreditUsage | None:
        """The usage row for a credit's period (any of the credit's effective-dated rows)."""
        result = await self.session.execute(
            self._scoped().where(
                CreditUsage.user_card_id == user_card_id,
                CreditUsage.card_credit_id.in_(card_credit_ids),
                CreditUsage.period_start == period_start,
            )
        )
        return result.scalars().first()


class SignupBonusTrackerRepository(UserOwnedRepository[SignupBonusTracker]):
    model = SignupBonusTracker

    async def for_card(self, user_card_id: UUID) -> SignupBonusTracker | None:
        result = await self.session.execute(
            self._scoped().where(SignupBonusTracker.user_card_id == user_card_id)
        )
        row: SignupBonusTracker | None = result.scalar_one_or_none()
        return row


class ImportBatchRepository(UserOwnedRepository[ImportBatch]):
    model = ImportBatch

    async def recent(self, limit: int) -> list[tuple[ImportBatch, int]]:
        """Newest batches first, with how many of their transactions still exist."""
        remaining = (
            select(func.count())
            .where(
                Transaction.user_id == self.user_id,
                Transaction.import_batch_id == ImportBatch.id,
            )
            .correlate(ImportBatch)
            .scalar_subquery()
        )
        result = await self.session.execute(
            select(ImportBatch, remaining)
            .where(ImportBatch.user_id == self.user_id)
            .order_by(ImportBatch.created_at.desc())
            .limit(limit)
        )
        return [(batch, int(count)) for batch, count in result.all()]

    async def remove_with_transactions(self, batch_id: UUID) -> int | None:
        """Delete the batch and every transaction it created. None if there's no batch."""
        if await self.get(batch_id) is None:
            return None
        result = await self.session.execute(
            delete(Transaction).where(
                Transaction.user_id == self.user_id, Transaction.import_batch_id == batch_id
            )
        )
        await self.delete(batch_id)
        return int(getattr(result, "rowcount", 0))
