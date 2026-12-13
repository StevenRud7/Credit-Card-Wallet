"""Admin moderation endpoints (PROJECT_BRIEF.md 4.7). Non-admins get 404.

Card data itself is never edited here: it lives in card-data/ YAML and the carddata CLI.
"""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query

from app.api.v1.catalog import _num
from app.auth.dependencies import AdminUserDep, SettingsDep, require_admin
from app.db.session import DbSession
from app.errors import ProblemError
from app.models import Category, MerchantCardCoding
from app.models.enums import DataStatus, ReportStatus
from app.repositories.moderation import DataReportRow
from app.schemas.admin import (
    AcceptMerchantReport,
    AdminCoding,
    AdminDataReport,
    AdminDataReportsResponse,
    AdminMerchantReport,
    AdminMerchantReportsResponse,
    CardDataStatus,
    CardDataStatusResponse,
    DataReportQuery,
    MerchantModerationResult,
    MerchantReportQuery,
    ModerationNote,
    RejectMerchantReport,
)
from app.schemas.catalog import CategoryRef
from app.schemas.reports import NamedRef
from app.services.moderation import (
    MerchantModeration,
    MerchantQueueItem,
    ModerationError,
    ModerationService,
)

router = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(require_admin)])

CARD_DATA_NOTE = (
    "Read-only. Card data is changed in the card-data YAML files with the carddata CLI "
    "(verify, review, seed), never in the web app."
)


@contextmanager
def moderation_errors() -> Iterator[None]:
    try:
        yield
    except ModerationError as exc:
        raise ProblemError(exc.status, exc.detail) from exc


def _service(session: DbSession, admin: AdminUserDep, settings: SettingsDep) -> ModerationService:
    return ModerationService(session, admin.id, settings.merchant_report_threshold)


ServiceDep = Annotated[ModerationService, Depends(_service)]


def _status(value: str) -> ReportStatus | None:
    return None if value == "all" else ReportStatus(value)


def _cat(category: Category | None) -> CategoryRef | None:
    return CategoryRef(slug=category.slug, name=category.name) if category else None


def _merchant_report(item: MerchantQueueItem) -> AdminMerchantReport:
    r = item.row
    report = r.report
    return AdminMerchantReport(
        id=report.id,
        created_at=report.created_at,
        merchant=NamedRef(slug=r.merchant.slug, name=r.merchant.name),
        merchant_default_category=CategoryRef(
            slug=r.default_category.slug, name=r.default_category.name
        ),
        card=NamedRef(slug=r.card.slug, name=r.card.name),
        network=NamedRef(slug=r.network.slug, name=r.network.name),
        observed_category=_cat(r.observed_category),
        observed_multiplier=(
            _num(report.observed_multiplier) if report.observed_multiplier is not None else None
        ),
        occurred_on=report.occurred_on,
        note=report.note,
        status=report.status.value,
        moderator_notes=report.moderator_notes,
        resolved_at=report.resolved_at,
        similar_open_reports=r.similar_open,
        surfaced=item.surfaced,
        confirmed_category=_cat(item.confirmed_category),
    )


def _coding(result: MerchantModeration) -> AdminCoding | None:
    coding: MerchantCardCoding | None = result.coding
    if coding is None or result.coding_category is None:
        return None
    row = result.item.row
    return AdminCoding(
        id=coding.id,
        merchant=NamedRef(slug=row.merchant.slug, name=row.merchant.name),
        card=NamedRef(slug=row.card.slug, name=row.card.name) if coding.card_id else None,
        network=(
            NamedRef(slug=row.network.slug, name=row.network.name) if coding.network_id else None
        ),
        category=CategoryRef(slug=result.coding_category.slug, name=result.coding_category.name),
        report_count=coding.report_count,
        status=coding.status.value,
    )


def _moderation(result: MerchantModeration) -> MerchantModerationResult:
    return MerchantModerationResult(
        report=_merchant_report(result.item),
        resolved_reports=result.resolved,
        coding=_coding(result),
    )


def _data_report(row: DataReportRow) -> AdminDataReport:
    report = row.report
    target = row.card or row.merchant
    entity_type: Literal["card", "merchant"] = "card" if row.card is not None else "merchant"
    return AdminDataReport(
        id=report.id,
        created_at=report.created_at,
        entity_type=entity_type,
        entity=NamedRef(slug=target.slug, name=target.name)
        if target
        else NamedRef(slug="", name="(removed)"),
        field=report.field,
        message=report.description,
        suggested_value=report.suggested_value,
        source_url=report.source_url,
        status=report.status.value,
        moderator_notes=report.moderator_notes,
        resolved_at=report.resolved_at,
    )


# ---- Merchant reports ----


@router.get("/merchant-reports", operation_id="adminListMerchantReports")
async def list_merchant_reports(
    service: ServiceDep, params: Annotated[MerchantReportQuery, Query()]
) -> AdminMerchantReportsResponse:
    """The merchant coding report queue. Open groups that reached the threshold come first."""
    items, total = await service.merchant_queue(
        status=_status(params.status),
        merchant=params.merchant,
        card=params.card,
        surfaced_only=params.surfaced_only,
        limit=params.limit,
        offset=params.offset,
    )
    return AdminMerchantReportsResponse(
        reports=[_merchant_report(i) for i in items], total=total, threshold=service.threshold
    )


@router.post("/merchant-reports/{report_id}/accept", operation_id="adminAcceptMerchantReport")
async def accept_merchant_report(
    report_id: UUID, body: AcceptMerchantReport, service: ServiceDep
) -> MerchantModerationResult:
    """Accept: confirms how the merchant codes on this card (or its network)."""
    with moderation_errors():
        result = await service.accept_merchant_report(
            report_id,
            note=body.note,
            scope=body.scope,
            category_slug=body.category,
            apply_to_similar=body.apply_to_similar,
        )
    return _moderation(result)


@router.post("/merchant-reports/{report_id}/reject", operation_id="adminRejectMerchantReport")
async def reject_merchant_report(
    report_id: UUID, body: RejectMerchantReport, service: ServiceDep
) -> MerchantModerationResult:
    with moderation_errors():
        result = await service.reject_merchant_report(
            report_id, note=body.note, apply_to_similar=body.apply_to_similar
        )
    return _moderation(result)


# ---- Data reports ----


@router.get("/data-reports", operation_id="adminListDataReports")
async def list_data_reports(
    service: ServiceDep, params: Annotated[DataReportQuery, Query()]
) -> AdminDataReportsResponse:
    rows, total = await service.data_queue(
        status=_status(params.status),
        entity_type=params.entity_type,
        limit=params.limit,
        offset=params.offset,
    )
    return AdminDataReportsResponse(reports=[_data_report(r) for r in rows], total=total)


@router.post("/data-reports/{report_id}/resolve", operation_id="adminResolveDataReport")
async def resolve_data_report(
    report_id: UUID, body: ModerationNote, service: ServiceDep
) -> AdminDataReport:
    """Mark a data report resolved (the data was fixed in card-data/, or was already right)."""
    with moderation_errors():
        row = await service.close_data_report(report_id, resolve=True, note=body.note)
    return _data_report(row)


@router.post("/data-reports/{report_id}/dismiss", operation_id="adminDismissDataReport")
async def dismiss_data_report(
    report_id: UUID, body: ModerationNote, service: ServiceDep
) -> AdminDataReport:
    with moderation_errors():
        row = await service.close_data_report(report_id, resolve=False, note=body.note)
    return _data_report(row)


# ---- Card data review status (read-only) ----


@router.get("/card-data-status", operation_id="adminCardDataStatus")
async def card_data_status(
    service: ServiceDep,
    data_status: Annotated[
        Literal["draft", "needs_review", "verified", "retired"] | None, Query()
    ] = None,
) -> CardDataStatusResponse:
    """Every card's review status: verified date, priority, and whether it is due again
    (top-priority cards weekly, others monthly). Read-only."""
    today = datetime.now(UTC).date()
    rows = await service.card_review_status(today, DataStatus(data_status) if data_status else None)
    return CardDataStatusResponse(
        as_of=today,
        cards=[
            CardDataStatus(
                slug=s.card.slug,
                name=s.card.name,
                issuer=s.issuer.name,
                data_status=s.card.data_status.value,
                priority=s.card.priority.value,
                last_verified_on=s.card.last_verified_on,
                reverify_every_days=s.reverify_every_days,
                due_on=s.due_on,
                days_overdue=s.days_overdue,
                stale=s.stale,
                open_data_reports=s.open_data_reports,
            )
            for s in rows
        ],
        stale_count=sum(1 for s in rows if s.stale),
        note=CARD_DATA_NOTE,
    )
