"""Admin moderation (PROJECT_BRIEF.md 4.7): report queues and card-data review status.

- Merchant reports: list and filter (groups of open reports that reach the configured
  threshold are flagged "surfaced" and listed first), accept or reject with a note.
  Accepting creates or updates the CONFIRMED `merchant_card_codings` row for the card (or
  its whole network); a different category confirmed earlier for the same target is
  marked rejected, so only one coding per target is current.
- Data reports: list, resolve or dismiss with a note.
- Card-data status is READ-ONLY. Card data is edited in YAML with the carddata CLI.

Every moderation action writes an `audit_events` row (who, what, which report; no text).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AuditEvent, Card, Category, Issuer, MerchantCardCoding, MerchantReport
from app.models.enums import CodingStatus, DataStatus, ReportStatus, VerificationPriority
from app.repositories.moderation import (
    DataReportRow,
    MerchantReportFilters,
    MerchantReportRow,
    ModerationRepository,
)
from app.services.reports import ReportError, clean_text

REVERIFY_DAYS = {VerificationPriority.TOP: 7, VerificationPriority.NORMAL: 30}


class ModerationError(Exception):
    def __init__(self, status: int, detail: str) -> None:
        super().__init__(detail)
        self.status = status
        self.detail = detail


@dataclass(frozen=True, slots=True)
class MerchantQueueItem:
    row: MerchantReportRow
    confirmed_category: Category | None
    surfaced: bool


@dataclass(frozen=True, slots=True)
class MerchantModeration:
    item: MerchantQueueItem
    resolved: int
    coding: MerchantCardCoding | None
    coding_category: Category | None


@dataclass(frozen=True, slots=True)
class CardReviewStatus:
    card: Card
    issuer: Issuer
    reverify_every_days: int
    due_on: date | None
    days_overdue: int
    stale: bool
    open_data_reports: int


def review_status(card: Card, today: date) -> tuple[int, date | None, int, bool]:
    """(re-verify interval, due date, days overdue, stale) for a card.

    Only verified cards go stale: top-priority cards are re-verified weekly and the rest
    monthly, counted from `last_verified_on`.
    """
    every = REVERIFY_DAYS[card.priority]
    if card.data_status is not DataStatus.VERIFIED or card.last_verified_on is None:
        return every, None, 0, False
    due = card.last_verified_on + timedelta(days=every)
    overdue = max((today - due).days, 0)
    return every, due, overdue, today > due


class ModerationService:
    def __init__(self, session: AsyncSession, admin_id: UUID, threshold: int) -> None:
        self.session = session
        self.admin_id = admin_id
        self.threshold = threshold
        self.repo = ModerationRepository(session)

    def _now(self) -> datetime:
        return datetime.now(UTC)

    def _audit(self, event_type: str, **metadata: str) -> None:
        self.session.add(
            AuditEvent(user_id=self.admin_id, event_type=event_type, event_metadata=metadata)
        )

    def _note(self, note: str | None) -> str | None:
        try:
            return clean_text(note, "The note")
        except ReportError as exc:
            raise ModerationError(exc.status, exc.detail) from exc

    # ---- merchant reports ----

    async def _items(self, rows: list[MerchantReportRow]) -> list[MerchantQueueItem]:
        codings = await self.repo.confirmed_codings(sorted({r.merchant.id for r in rows}))
        by_card: dict[tuple[UUID, UUID], Category] = {}
        by_network: dict[tuple[UUID, UUID], Category] = {}
        for coding, category in codings:
            if coding.card_id is not None:
                by_card[(coding.merchant_id, coding.card_id)] = category
            elif coding.network_id is not None:
                by_network[(coding.merchant_id, coding.network_id)] = category
        return [
            MerchantQueueItem(
                row=r,
                confirmed_category=by_card.get((r.merchant.id, r.card.id))
                or by_network.get((r.merchant.id, r.network.id)),
                surfaced=r.similar_open >= self.threshold,
            )
            for r in rows
        ]

    async def merchant_queue(
        self,
        *,
        status: ReportStatus | None,
        merchant: str | None,
        card: str | None,
        surfaced_only: bool,
        limit: int,
        offset: int,
    ) -> tuple[list[MerchantQueueItem], int]:
        rows, total = await self.repo.merchant_reports(
            MerchantReportFilters(status, merchant, card, surfaced_only, self.threshold),
            limit,
            offset,
        )
        return await self._items(rows), total

    async def _item(self, report_id: UUID) -> MerchantQueueItem:
        row = await self.repo.merchant_report_row(report_id)
        if row is None:
            raise ModerationError(404, "Report not found.")
        return (await self._items([row]))[0]

    async def _open_report(self, report_id: UUID) -> MerchantReport:
        report = await self.repo.lock_merchant_report(report_id)
        if report is None:
            raise ModerationError(404, "Report not found.")
        if report.status is not ReportStatus.OPEN:
            raise ModerationError(409, "This report was already moderated.")
        if report.merchant_id is None:
            raise ModerationError(409, "This merchant no longer exists; reject the report.")
        return report

    def _close(self, reports: list[MerchantReport], status: ReportStatus, note: str | None) -> None:
        now = self._now()
        for r in reports:
            r.status = status
            r.moderator_notes = note
            r.resolved_at = now

    async def accept_merchant_report(
        self,
        report_id: UUID,
        *,
        note: str | None,
        scope: str,
        category_slug: str | None,
        apply_to_similar: bool,
    ) -> MerchantModeration:
        report = await self._open_report(report_id)
        note = self._note(note)
        if category_slug is not None:
            category = (
                await self.session.execute(select(Category).where(Category.slug == category_slug))
            ).scalar_one_or_none()
            if category is None:
                raise ModerationError(422, "Unknown category.")
        else:
            category = (
                await self.session.get(Category, report.observed_category_id)
                if report.observed_category_id is not None
                else None
            )
            if category is None:
                raise ModerationError(422, "Choose the category this merchant codes as.")
        card = await self.session.get(Card, report.card_id)
        merchant_id = report.merchant_id
        if card is None or merchant_id is None:  # pragma: no cover - checked/cascaded above
            raise ModerationError(404, "Report not found.")

        reports = [report]
        if apply_to_similar:
            reports += list(await self.repo.similar_open_reports(report))
        self._close(reports, ReportStatus.ACCEPTED, note)

        coding = await self._confirm_coding(
            merchant_id=merchant_id,
            card_id=card.id if scope == "card" else None,
            network_id=card.network_id if scope == "network" else None,
            category=category,
            added_reports=len(reports),
            note=note,
        )
        self._audit(
            "merchant_report_accepted",
            report_id=str(report.id),
            resolved=str(len(reports)),
            coding_id=str(coding.id),
            scope=scope,
        )
        await self.session.commit()
        return MerchantModeration(await self._item(report_id), len(reports), coding, category)

    async def _confirm_coding(
        self,
        *,
        merchant_id: UUID,
        card_id: UUID | None,
        network_id: UUID | None,
        category: Category,
        added_reports: int,
        note: str | None,
    ) -> MerchantCardCoding:
        target = (
            MerchantCardCoding.card_id == card_id
            if card_id is not None
            else MerchantCardCoding.network_id == network_id
        )
        existing = list(
            (
                await self.session.execute(
                    select(MerchantCardCoding)
                    .where(MerchantCardCoding.merchant_id == merchant_id, target)
                    .with_for_update()
                )
            ).scalars()
        )
        coding = next((c for c in existing if c.observed_category_id == category.id), None)
        for other in existing:
            if other is not coding and other.status is CodingStatus.CONFIRMED:
                # Superseded: a merchant codes one way on a given card at a time.
                other.status = CodingStatus.REJECTED
        if coding is None:
            coding = MerchantCardCoding(
                merchant_id=merchant_id,
                card_id=card_id,
                network_id=network_id,
                observed_category_id=category.id,
                report_count=0,
            )
            self.session.add(coding)
        coding.status = CodingStatus.CONFIRMED
        coding.report_count = (coding.report_count or 0) + added_reports
        coding.note = note
        await self.session.flush()
        return coding

    async def reject_merchant_report(
        self, report_id: UUID, *, note: str | None, apply_to_similar: bool
    ) -> MerchantModeration:
        report = await self.repo.lock_merchant_report(report_id)
        if report is None:
            raise ModerationError(404, "Report not found.")
        if report.status is not ReportStatus.OPEN:
            raise ModerationError(409, "This report was already moderated.")
        note = self._note(note)
        reports = [report]
        if apply_to_similar:
            reports += list(await self.repo.similar_open_reports(report))
        self._close(reports, ReportStatus.REJECTED, note)
        self._audit(
            "merchant_report_rejected", report_id=str(report.id), resolved=str(len(reports))
        )
        await self.session.commit()
        return MerchantModeration(await self._item(report_id), len(reports), None, None)

    # ---- data reports ----

    async def data_queue(
        self, *, status: ReportStatus | None, entity_type: str | None, limit: int, offset: int
    ) -> tuple[list[DataReportRow], int]:
        return await self.repo.data_reports(status, entity_type, limit, offset)

    async def close_data_report(
        self, report_id: UUID, *, resolve: bool, note: str | None
    ) -> DataReportRow:
        report = await self.repo.lock_data_report(report_id)
        if report is None:
            raise ModerationError(404, "Report not found.")
        if report.status is not ReportStatus.OPEN:
            raise ModerationError(409, "This report was already handled.")
        report.status = ReportStatus.ACCEPTED if resolve else ReportStatus.REJECTED
        report.moderator_notes = self._note(note)
        report.resolved_at = self._now()
        self._audit(
            "data_report_resolved" if resolve else "data_report_dismissed",
            report_id=str(report.id),
        )
        await self.session.commit()
        row = await self.repo.data_report_row(report_id)
        if row is None:  # pragma: no cover - the report was just updated
            raise ModerationError(404, "Report not found.")
        return row

    # ---- card data review status (read-only) ----

    async def card_review_status(
        self, today: date, data_status: DataStatus | None
    ) -> list[CardReviewStatus]:
        open_reports = await self.repo.open_data_reports_by_card()
        out: list[CardReviewStatus] = []
        for card, issuer in await self.repo.cards_with_issuers():
            if data_status is not None and card.data_status is not data_status:
                continue
            every, due, overdue, stale = review_status(card, today)
            out.append(
                CardReviewStatus(
                    card=card,
                    issuer=issuer,
                    reverify_every_days=every,
                    due_on=due,
                    days_overdue=overdue,
                    stale=stale,
                    open_data_reports=open_reports.get(card.id, 0),
                )
            )
        out.sort(
            key=lambda s: (
                not s.stale,
                -s.days_overdue,
                s.due_on or date.max,
                s.card.name.lower(),
            )
        )
        return out
