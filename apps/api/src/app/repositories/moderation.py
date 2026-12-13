"""Cross-user reads and writes for the admin moderation queues.

Reports are user-owned rows, so the user-scope guard would block these queries. Every
statement here opts out EXPLICITLY with `SKIP_USER_SCOPE_CHECK`, and this repository is
only used by `app.services.moderation`, whose routes require an admin (non-admins get
404). Nothing here returns who filed a report.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any
from uuid import UUID

from sqlalchemy import Select, and_, case, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.db.user_scope_guard import SKIP_USER_SCOPE_CHECK
from app.models import (
    Card,
    Category,
    DataReport,
    Issuer,
    Merchant,
    MerchantCardCoding,
    MerchantReport,
    Network,
)
from app.models.enums import CodingStatus, ReportStatus

CROSS_USER: dict[str, Any] = {SKIP_USER_SCOPE_CHECK: True}

ObservedCategory = aliased(Category, name="observed_category")
DefaultCategory = aliased(Category, name="default_category")

# report, merchant, its default category, card, network, observed category, open count
type MerchantReportSelect = Select[MerchantReport, Merchant, Category, Card, Network, Category, Any]


@dataclass(frozen=True, slots=True)
class MerchantReportRow:
    report: MerchantReport
    merchant: Merchant
    default_category: Category
    card: Card
    network: Network
    observed_category: Category | None
    similar_open: int


@dataclass(frozen=True, slots=True)
class DataReportRow:
    report: DataReport
    card: Card | None
    merchant: Merchant | None


@dataclass(frozen=True, slots=True)
class MerchantReportFilters:
    status: ReportStatus | None
    merchant: str | None
    card: str | None
    surfaced_only: bool
    threshold: int


class ModerationRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    # ---- merchant reports ----

    def _merchant_reports(self, f: MerchantReportFilters) -> tuple[MerchantReportSelect, Any]:
        open_counts = (
            select(
                MerchantReport.merchant_id,
                MerchantReport.card_id,
                MerchantReport.observed_category_id,
                func.count().label("n"),
            )
            .where(MerchantReport.status == ReportStatus.OPEN)
            .group_by(
                MerchantReport.merchant_id,
                MerchantReport.card_id,
                MerchantReport.observed_category_id,
            )
            .subquery("open_counts")
        )
        similar = func.coalesce(open_counts.c.n, 0)
        stmt = (
            select(
                MerchantReport,
                Merchant,
                DefaultCategory,
                Card,
                Network,
                ObservedCategory,
                similar.label("similar_open"),
            )
            .join(Merchant, Merchant.id == MerchantReport.merchant_id)
            .join(DefaultCategory, DefaultCategory.id == Merchant.default_category_id)
            .join(Card, Card.id == MerchantReport.card_id)
            .join(Network, Network.id == Card.network_id)
            .outerjoin(ObservedCategory, ObservedCategory.id == MerchantReport.observed_category_id)
            .outerjoin(
                open_counts,
                and_(
                    open_counts.c.merchant_id == MerchantReport.merchant_id,
                    open_counts.c.card_id == MerchantReport.card_id,
                    open_counts.c.observed_category_id.is_not_distinct_from(
                        MerchantReport.observed_category_id
                    ),
                ),
            )
        )
        if f.status is not None:
            stmt = stmt.where(MerchantReport.status == f.status)
        if f.merchant:
            stmt = stmt.where(Merchant.slug == f.merchant)
        if f.card:
            stmt = stmt.where(Card.slug == f.card)
        if f.surfaced_only:
            stmt = stmt.where(similar >= f.threshold)
        return stmt, similar

    async def merchant_reports(
        self, f: MerchantReportFilters, limit: int, offset: int
    ) -> tuple[list[MerchantReportRow], int]:
        stmt, similar = self._merchant_reports(f)
        total = await self.session.scalar(
            select(func.count()).select_from(stmt.subquery()), execution_options=CROSS_USER
        )
        order: tuple[Any, ...]
        if f.status is ReportStatus.OPEN:
            # Groups that reached the threshold first, then oldest first.
            order = (
                case((similar >= f.threshold, 0), else_=1),
                MerchantReport.created_at,
                MerchantReport.id,
            )
        else:
            order = (
                MerchantReport.resolved_at.desc().nulls_first(),
                MerchantReport.created_at.desc(),
                MerchantReport.id,
            )
        result = await self.session.execute(
            stmt.order_by(*order).limit(limit).offset(offset), execution_options=CROSS_USER
        )
        rows = [MerchantReportRow(*row) for row in result.tuples()]
        return rows, int(total or 0)

    async def merchant_report_row(self, report_id: UUID) -> MerchantReportRow | None:
        stmt, _ = self._merchant_reports(
            MerchantReportFilters(None, None, None, surfaced_only=False, threshold=0)
        )
        result = await self.session.execute(
            stmt.where(MerchantReport.id == report_id), execution_options=CROSS_USER
        )
        row = result.tuples().first()
        return MerchantReportRow(*row) if row is not None else None

    async def lock_merchant_report(self, report_id: UUID) -> MerchantReport | None:
        result = await self.session.execute(
            select(MerchantReport).where(MerchantReport.id == report_id).with_for_update(),
            execution_options=CROSS_USER,
        )
        row: MerchantReport | None = result.scalar_one_or_none()
        return row

    async def similar_open_reports(self, report: MerchantReport) -> Sequence[MerchantReport]:
        """Other OPEN reports for the same merchant, card and observed category."""
        result = await self.session.execute(
            select(MerchantReport)
            .where(
                MerchantReport.id != report.id,
                MerchantReport.status == ReportStatus.OPEN,
                MerchantReport.merchant_id == report.merchant_id,
                MerchantReport.card_id == report.card_id,
                MerchantReport.observed_category_id.is_not_distinct_from(
                    report.observed_category_id
                ),
            )
            .with_for_update(),
            execution_options=CROSS_USER,
        )
        return result.scalars().all()

    async def confirmed_codings(
        self, merchant_ids: Sequence[UUID]
    ) -> Sequence[tuple[MerchantCardCoding, Category]]:
        if not merchant_ids:
            return []
        result = await self.session.execute(
            select(MerchantCardCoding, Category)
            .join(Category, Category.id == MerchantCardCoding.observed_category_id)
            .where(
                MerchantCardCoding.merchant_id.in_(merchant_ids),
                MerchantCardCoding.status == CodingStatus.CONFIRMED,
            )
        )
        return result.tuples().all()

    # ---- data reports ----

    def _data_reports(
        self, status: ReportStatus | None, entity_type: str | None
    ) -> Select[DataReport, Card, Merchant]:
        stmt = (
            select(DataReport, Card, Merchant)
            .outerjoin(Card, Card.id == DataReport.card_id)
            .outerjoin(Merchant, Merchant.id == DataReport.merchant_id)
        )
        if status is not None:
            stmt = stmt.where(DataReport.status == status)
        if entity_type == "card":
            stmt = stmt.where(DataReport.card_id.is_not(None))
        elif entity_type == "merchant":
            stmt = stmt.where(DataReport.merchant_id.is_not(None))
        return stmt

    async def data_reports(
        self, status: ReportStatus | None, entity_type: str | None, limit: int, offset: int
    ) -> tuple[list[DataReportRow], int]:
        stmt = self._data_reports(status, entity_type)
        total = await self.session.scalar(
            select(func.count()).select_from(stmt.subquery()), execution_options=CROSS_USER
        )
        if status is ReportStatus.OPEN:
            order: tuple[Any, ...] = (DataReport.created_at, DataReport.id)
        else:
            order = (
                DataReport.resolved_at.desc().nulls_first(),
                DataReport.created_at.desc(),
                DataReport.id,
            )
        result = await self.session.execute(
            stmt.order_by(*order).limit(limit).offset(offset), execution_options=CROSS_USER
        )
        return [DataReportRow(*row) for row in result.tuples()], int(total or 0)

    async def data_report_row(self, report_id: UUID) -> DataReportRow | None:
        result = await self.session.execute(
            self._data_reports(None, None).where(DataReport.id == report_id),
            execution_options=CROSS_USER,
        )
        row = result.tuples().first()
        return DataReportRow(*row) if row is not None else None

    async def lock_data_report(self, report_id: UUID) -> DataReport | None:
        result = await self.session.execute(
            select(DataReport).where(DataReport.id == report_id).with_for_update(),
            execution_options=CROSS_USER,
        )
        row: DataReport | None = result.scalar_one_or_none()
        return row

    async def open_data_reports_by_card(self) -> dict[UUID, int]:
        result = await self.session.execute(
            select(DataReport.card_id, func.count())
            .where(DataReport.status == ReportStatus.OPEN, DataReport.card_id.is_not(None))
            .group_by(DataReport.card_id),
            execution_options=CROSS_USER,
        )
        return {card_id: int(n) for card_id, n in result.tuples() if card_id is not None}

    # ---- catalog review status ----

    async def cards_with_issuers(self) -> Sequence[tuple[Card, Issuer]]:
        result = await self.session.execute(
            select(Card, Issuer).join(Issuer, Issuer.id == Card.issuer_id).order_by(Card.name)
        )
        return result.tuples().all()
