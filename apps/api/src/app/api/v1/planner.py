"""Next-card planner: profile, applications and the plan (PROJECT_BRIEF.md 4.3, 8.12, 11)."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query, status

from app.api.v1.recommendations import spending_basis_out
from app.auth.dependencies import CurrentUserDep
from app.content.disclaimers import NOT_FINANCIAL_ADVICE, VERIFY_WITH_ISSUER
from app.db.session import DbSession
from app.domain.planner import RuleHit
from app.domain.planner.schedule import CandidateSummary, Pick
from app.errors import ProblemError
from app.models import User
from app.schemas.planner import (
    ApplicationIn,
    ApplicationOut,
    ApplicationsResponse,
    CandidateMonthOut,
    CandidateOut,
    CardSummary,
    MonthOut,
    PickOut,
    PlannerProfile,
    PlannerProfileIn,
    PlanResponse,
    RuleHitOut,
)
from app.schemas.wallet import MemberRef
from app.services.planner import (
    ApplicationRow,
    CardInfo,
    PlannerError,
    PlannerService,
    ProfileView,
)
from app.services.recurring import user_today

router = APIRouter(prefix="/planner", tags=["planner"])

MemberQuery = Annotated[
    UUID | None, Query(description="Household member (default: your primary member).")
]


@contextmanager
def planner_errors() -> Iterator[None]:
    try:
        yield
    except PlannerError as exc:
        raise ProblemError(exc.status, exc.detail) from exc


async def _today(session: DbSession, user_id: UUID) -> date:
    user = await session.get(User, user_id)
    return user_today(user.timezone if user else "UTC")


def _cents(value: Decimal | int) -> int:
    return int(Decimal(value).quantize(Decimal(1), rounding=ROUND_HALF_UP))


def _profile(v: ProfileView) -> PlannerProfile:
    return PlannerProfile(
        member=MemberRef(id=v.member.id, name=v.member.name),
        score_range=v.score_range.value,
        loan_type=v.loan_type.value if v.loan_type else None,
        loan_date=v.loan_date,
        pause_months=v.pause_months,
        max_new_per_year=v.max_new_per_year,
        spacing_days=v.spacing_days,
        saved=v.saved,
    )


def _card(info: CardInfo) -> CardSummary:
    return CardSummary(
        slug=info.card.slug,
        name=info.card.name,
        issuer=info.issuer.name,
        color=info.card.color,
        annual_fee_cents=info.annual_fee_cents,
        last_verified_on=info.card.last_verified_on,
    )


def _application(row: ApplicationRow) -> ApplicationOut:
    a = row.application
    return ApplicationOut(
        id=a.id,
        member=MemberRef(id=row.member.id, name=row.member.name),
        card=(
            CardSummary(
                slug=row.card.slug,
                name=row.card.name,
                issuer=row.issuer.name if row.issuer else "",
                color=row.card.color,
                annual_fee_cents=None,
                last_verified_on=row.card.last_verified_on,
            )
            if row.card
            else None
        ),
        card_text=a.card_text,
        issuer=row.issuer.name if row.issuer else None,
        applied_on=a.applied_on,
        result=a.result.value,
        bonus_received_on=a.bonus_received_on,
    )


def _hit(h: RuleHit) -> RuleHitOut:
    return RuleHitOut(
        rule_slug=h.rule.slug,
        rule_name=h.rule.name,
        effect=h.effect.value,
        clears_on=h.clears_on,
        detail=h.detail,
    )


def _pick(pick: Pick, cards: dict[str, CardInfo]) -> PickOut:
    return PickOut(
        card=_card(cards[pick.slug]),
        apply_on=pick.apply_on,
        value_cents=_cents(pick.value_cents),
        marginal_rewards_cents=_cents(pick.marginal_rewards_cents),
        annual_fee_cents=pick.annual_fee_cents,
        first_year_fee_cents=pick.first_year_fee_cents,
        benefits_cents=_cents(pick.benefits_cents),
        bonus_cents=_cents(pick.bonus_cents),
        bonus_reachable=pick.bonus_reachable,
        why=list(pick.why),
        cautions=list(pick.cautions),
    )


def _candidate(c: CandidateSummary, cards: dict[str, CardInfo]) -> CandidateOut:
    return CandidateOut(
        card=_card(cards[c.slug]),
        status=c.status.value,
        clears_on=c.clears_on,
        bonus_clears_on=c.bonus_clears_on,
        value_cents=_cents(c.value_cents),
        bonus_reachable=c.bonus_reachable,
        planned_on=c.planned_on,
        why_not_now=list(c.why_not_now),
        cautions=list(c.cautions),
        blocks=[_hit(h) for h in c.blocks],
        bonus_blocks=[_hit(h) for h in c.bonus_blocks],
    )


@router.get("", operation_id="getPlan")
async def get_plan(
    user: CurrentUserDep,
    session: DbSession,
    member_id: MemberQuery = None,
    months: Annotated[int, Query(ge=12, le=24, description="Months to plan: 12 or 24.")] = 12,
) -> PlanResponse:
    """A 12- or 24-month plan for one household member: which card to get and when, with
    a "why" for each pick and a "why not now" for every other card."""
    with planner_errors():
        result = await PlannerService(session, user.id).plan(
            member_id, months, await _today(session, user.id)
        )
    plan, cards = result.plan, result.cards
    candidates = sorted(plan.candidates, key=lambda c: (-c.value_cents, c.slug))
    return PlanResponse(
        member=MemberRef(id=result.member.id, name=result.member.name),
        as_of=plan.as_of,
        months=[
            MonthOut(
                month=m.month,
                status=m.status.value,
                opens_on=m.opens_on,
                pick=_pick(m.pick, cards) if m.pick else None,
                notes=list(m.notes),
                candidates=[
                    CandidateMonthOut(
                        slug=c.slug,
                        status=c.status.value,
                        clears_on=c.clears_on,
                        rules=list(c.rules),
                    )
                    for c in m.candidates
                ],
            )
            for m in plan.months
        ],
        candidates=[_candidate(c, cards) for c in candidates],
        pause_starts_on=plan.pause[0] if plan.pause else None,
        pause_ends_on=plan.pause[1] if plan.pause else None,
        yearly_spend_cents=plan.yearly_spend_cents,
        spending_basis=spending_basis_out(result.basis),
        new_cards_24=result.new_cards_24,
        profile=_profile(result.profile),
        notes=list(plan.notes),
        disclaimers=[NOT_FINANCIAL_ADVICE, VERIFY_WITH_ISSUER],
    )


@router.get("/profile", operation_id="getPlannerProfile")
async def get_profile(
    user: CurrentUserDep, session: DbSession, member_id: MemberQuery = None
) -> PlannerProfile:
    with planner_errors():
        return _profile(await PlannerService(session, user.id).profile(member_id))


@router.put("/profile", operation_id="putPlannerProfile")
async def put_profile(
    body: PlannerProfileIn, user: CurrentUserDep, session: DbSession, member_id: MemberQuery = None
) -> PlannerProfile:
    with planner_errors():
        return _profile(
            await PlannerService(session, user.id).save_profile(member_id, body.model_dump())
        )


@router.get("/applications", operation_id="listApplications")
async def list_applications(
    user: CurrentUserDep, session: DbSession, member_id: MemberQuery = None
) -> ApplicationsResponse:
    """Applications you entered (all members unless `member_id` is given), newest first."""
    with planner_errors():
        rows = await PlannerService(session, user.id).list_applications(member_id)
    return ApplicationsResponse(applications=[_application(r) for r in rows])


@router.post("/applications", operation_id="addApplication", status_code=status.HTTP_201_CREATED)
async def add_application(
    body: ApplicationIn, user: CurrentUserDep, session: DbSession
) -> ApplicationOut:
    with planner_errors():
        row = await PlannerService(session, user.id).add_application(
            body.model_dump(), await _today(session, user.id)
        )
    return _application(row)


@router.delete(
    "/applications/{application_id}",
    operation_id="deleteApplication",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_application(
    application_id: UUID, user: CurrentUserDep, session: DbSession
) -> None:
    with planner_errors():
        await PlannerService(session, user.id).delete_application(application_id)
