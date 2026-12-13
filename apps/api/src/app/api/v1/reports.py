"""Community reports from signed-in users (PROJECT_BRIEF.md 4.2, 4.6). Rate-limited."""

from __future__ import annotations

from fastapi import APIRouter, Request, Response, status

from app.api.v1.catalog import _num
from app.auth.dependencies import CurrentUserDep, enforce_limit
from app.db.session import DbSession
from app.errors import ProblemError
from app.schemas.catalog import CategoryRef
from app.schemas.reports import (
    DataReportOut,
    DataReportRequest,
    MerchantReportOut,
    MerchantReportRequest,
    NamedRef,
)
from app.services import rate_limit as limits
from app.services.reports import ReportError, ReportService

router = APIRouter(prefix="/reports", tags=["reports"])


@router.post(
    "/merchant",
    operation_id="reportMerchantCoding",
    status_code=status.HTTP_201_CREATED,
    responses={
        200: {"description": "Your earlier open report was updated.", "model": MerchantReportOut}
    },
)
async def report_merchant(
    body: MerchantReportRequest,
    request: Request,
    response: Response,
    user: CurrentUserDep,
    session: DbSession,
) -> MerchantReportOut:
    """Report how a purchase at a merchant actually coded on a card in your wallet.

    Reporting the same merchant and card again updates your open report (idempotent).
    """
    await enforce_limit(request, limits.MERCHANT_REPORT_PER_USER, str(user.id))
    try:
        view = await ReportService(session, user.id).report_merchant_coding(
            merchant_slug=body.merchant_slug,
            user_card_id=body.user_card_id,
            observed_category=body.observed_category,
            observed_multiplier=body.observed_multiplier,
            occurred_on=body.occurred_on,
            note=body.note,
        )
    except ReportError as exc:
        raise ProblemError(exc.status, exc.detail) from exc
    if view.updated_existing:
        response.status_code = status.HTTP_200_OK
    report = view.report
    return MerchantReportOut(
        id=report.id,
        merchant=NamedRef(slug=view.merchant.slug, name=view.merchant.name),
        card=NamedRef(slug=view.card.slug, name=view.card.name),
        observed_category=(
            CategoryRef(slug=view.category.slug, name=view.category.name) if view.category else None
        ),
        observed_multiplier=(
            _num(report.observed_multiplier) if report.observed_multiplier is not None else None
        ),
        occurred_on=report.occurred_on,
        note=report.note,
        status=report.status.value,
        created_at=report.created_at,
        updated_existing=view.updated_existing,
    )


@router.post("/data", operation_id="reportData", status_code=status.HTTP_201_CREATED)
async def report_data(
    body: DataReportRequest, request: Request, user: CurrentUserDep, session: DbSession
) -> DataReportOut:
    """Report outdated or incorrect data on a card or merchant."""
    await enforce_limit(request, limits.DATA_REPORT_PER_USER, str(user.id))
    try:
        view = await ReportService(session, user.id).report_data(
            entity_type=body.entity_type,
            entity_slug=body.entity_slug,
            field=body.field,
            message=body.message,
            suggested_value=body.suggested_value,
            source_url=body.source_url,
        )
    except ReportError as exc:
        raise ProblemError(exc.status, exc.detail) from exc
    report = view.report
    return DataReportOut(
        id=report.id,
        entity_type=body.entity_type,
        entity=NamedRef(slug=view.slug, name=view.name),
        field=report.field,
        message=report.description,
        suggested_value=report.suggested_value,
        source_url=report.source_url,
        status=report.status.value,
        created_at=report.created_at,
    )
