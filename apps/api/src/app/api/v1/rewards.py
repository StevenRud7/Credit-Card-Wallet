"""Rewards dashboard: earned vs. missed summaries and the biggest misses."""

from __future__ import annotations

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Query

from app.api.v1.spending import _card
from app.auth.dependencies import CurrentUserDep
from app.db.session import DbSession
from app.errors import ProblemError
from app.models import User
from app.schemas.catalog import CategoryRef
from app.schemas.rewards import (
    MissedItem,
    MissedQuery,
    MissedResponse,
    RewardFigures,
    RewardGroup,
    RewardsRange,
    RewardsSummaryResponse,
    SummaryQuery,
)
from app.services.dashboard import DashboardError, DashboardService, Tally, cents, default_range
from app.services.recurring import user_today

router = APIRouter(prefix="/rewards", tags=["rewards"])


async def _range(session: DbSession, user_id: object, params: RewardsRange) -> tuple[date, date]:
    user = await session.get(User, user_id)
    start, end = default_range(user_today(user.timezone if user else "UTC"))
    return params.date_from or start, params.date_to or end


def _figures(t: Tally) -> dict[str, int]:
    return {
        "spend_cents": t.spend_cents,
        "earned_cents": cents(t.earned),
        "optimal_cents": cents(t.optimal),
        "missed_cents": cents(t.missed),
        "transaction_count": t.transactions,
    }


@router.get("/summary", operation_id="getRewardsSummary")
async def get_summary(
    user: CurrentUserDep, session: DbSession, params: Annotated[SummaryQuery, Query()]
) -> RewardsSummaryResponse:
    """Earned vs. missed for a date range, grouped by month, category or card."""
    date_from, date_to = await _range(session, user.id, params)
    try:
        summary = await DashboardService(session, user.id).summary(
            date_from, date_to, params.group_by
        )
    except DashboardError as exc:
        raise ProblemError(exc.status, exc.detail) from exc
    return RewardsSummaryResponse(
        date_from=summary.date_from,
        date_to=summary.date_to,
        group_by=summary.group_by,
        totals=RewardFigures(**_figures(summary.totals)),
        unknown_card_count=summary.unknown_card_count,
        groups=[
            RewardGroup(key=g.key, label=g.label, color=g.color, **_figures(g.tally))
            for g in summary.groups
        ],
    )


@router.get("/missed", operation_id="getMissedRewards")
async def get_missed(
    user: CurrentUserDep, session: DbSession, params: Annotated[MissedQuery, Query()]
) -> MissedResponse:
    """Purchases where another card in your wallet would have earned more, biggest first."""
    date_from, date_to = await _range(session, user.id, params)
    try:
        missed = await DashboardService(session, user.id).missed(date_from, date_to, params.limit)
    except DashboardError as exc:
        raise ProblemError(exc.status, exc.detail) from exc
    return MissedResponse(
        date_from=missed.date_from,
        date_to=missed.date_to,
        total_missed_cents=cents(missed.total_missed),
        missed_count=missed.count,
        items=[
            MissedItem(
                transaction_id=m.row.tx.id,
                occurred_on=m.row.tx.occurred_on,
                merchant=m.row.merchant.name if m.row.merchant else m.row.tx.merchant_text,
                category=CategoryRef(slug=m.row.category.slug, name=m.row.category.name),
                amount_cents=m.row.tx.amount_cents,
                card=_card(m.row.card),
                best_card=_card(m.best),
                earned_cents=cents(m.scored.earned_cents),
                optimal_cents=cents(m.scored.optimal_cents),
                missed_cents=cents(m.scored.missed_cents),
                reasons=list(m.reasons),
                used_card_notes=list(m.used_notes),
            )
            for m in missed.rows
        ],
    )
