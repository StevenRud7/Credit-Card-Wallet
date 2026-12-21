"""Coverage: how your cards overlap, where they leave gaps, and which never win."""

from __future__ import annotations

from decimal import Decimal
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query

from app.auth.dependencies import CurrentUserDep
from app.content import disclaimers
from app.db.session import DbSession
from app.domain import coverage as cov
from app.errors import ProblemError
from app.schemas.catalog import CategoryRef
from app.schemas.coverage import (
    CardCategoryValue,
    CategoryCoverage,
    CoverageCard,
    CoverageResponse,
    RedundantCard,
)
from app.schemas.recommendations import ProgramRef
from app.schemas.wallet import MemberRef
from app.services.coverage import CoverageReport, CoverageService
from app.services.dashboard import cents
from app.services.recommendations import RecommendationError

router = APIRouter(prefix="/rewards", tags=["rewards"])

DISCLAIMERS = [disclaimers.NOT_FINANCIAL_ADVICE, disclaimers.VERIFY_WITH_ISSUER]


def _rate(value: Decimal) -> str:
    """Cents per $1 to 2 places, without trailing zeros: '4.50' -> '4.5'."""
    q = value.quantize(Decimal("0.01"))
    return format(q.normalize(), "f") if q else "0"


def _card_value(v: cov.CardValue, report: CoverageReport) -> CardCategoryValue:
    program = report.ctx.programs.get(v.program)
    return CardCategoryValue(
        user_card_id=UUID(v.user_card_id),
        name=v.card_name,
        program=ProgramRef(slug=v.program, name=program.name if program else v.program),
        cents_per_dollar=_rate(v.cents_per_dollar),
        multiplier=_rate(v.effective_multiplier),
        base_only=v.base_only,
        reasons=[report.humanize(r) for r in v.reasons],
    )


def _row(row: cov.CategoryCoverage, report: CoverageReport) -> CategoryCoverage:
    return CategoryCoverage(
        category=CategoryRef(
            slug=row.category, name=report.category_names.get(row.category, row.category)
        ),
        spend_cents=row.spend_cents,
        cards=[_card_value(c, report) for c in row.cards],
        leaders=[UUID(i) for i in row.leaders],
        runner_up_id=UUID(row.runner_up.user_card_id) if row.runner_up else None,
        overlap=row.overlap,
        gap=row.gap,
        gain_cents_per_dollar=_rate(row.gain_cents_per_dollar),
        gain_cents=cents(row.gain_cents),
    )


@router.get("/coverage", operation_id="getCoverage")
async def get_coverage(
    user: CurrentUserDep,
    session: DbSession,
    member_id: Annotated[UUID | None, Query(description="Defaults to your primary member.")] = None,
) -> CoverageResponse:
    """How your open cards cover each spending category: the best card, the runner-up,
    where cards overlap, gaps no card covers well, and cards that never come out on top.
    Values use cap room left today and your last 12 months of spending."""
    try:
        report = await CoverageService(session, user.id).coverage(member_id)
    except RecommendationError as exc:
        raise ProblemError(exc.status, exc.detail) from exc
    result = report.result
    return CoverageResponse(
        as_of=report.as_of,
        period_start=report.period[0],
        period_end=report.period[1],
        member=MemberRef(id=report.member_id, name=report.member_name),
        overlap_tolerance=_rate(cov.OVERLAP_TOLERANCE),
        gap_threshold=_rate(cov.GAP_THRESHOLD),
        cards=[
            CoverageCard(
                id=UUID(c.user_card_id),
                name=c.name,
                card_slug=c.card_slug,
                issuer=c.issuer,
                network=c.network,
                color=c.color,
                annual_fee_cents=c.annual_fee_cents,
            )
            for c in report.cards
        ],
        categories=[_row(r, report) for r in result.categories],
        top=list(result.top),
        overlaps=list(result.overlaps),
        gaps=list(result.gaps),
        redundant=[
            RedundantCard(
                user_card_id=UUID(r.user_card_id),
                name=r.card_name,
                annual_fee_cents=r.annual_fee_cents,
            )
            for r in result.redundant
        ],
        reasons=list(result.reasons),
        disclaimers=DISCLAIMERS,
    )
