"""Per-card trackers: fee check, statement credits, sign-up bonus (PROJECT_BRIEF.md 4.2, 11)."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, status

from app.auth.dependencies import CurrentUserDep
from app.db.session import DbSession
from app.domain.credits import CreditStatus
from app.domain.fees import FeeWindow
from app.errors import ProblemError
from app.models import Card, UserCard
from app.schemas.spending import CardRef
from app.schemas.trackers import (
    BonusOfferOut,
    BonusProgressOut,
    CardCreditsResponse,
    CreditOut,
    CreditOverviewItem,
    CreditPeriodOut,
    CreditsOverviewResponse,
    CreditUsageIn,
    DowngradeOut,
    FeeCheckResponse,
    FeeWindowOut,
    SignupBonusIn,
    SignupBonusResponse,
)
from app.services.bonus_tracker import BonusService, BonusView, Offer
from app.services.credits_tracker import CardCredits, CreditsService
from app.services.dashboard import cents
from app.services.fee_check import card_fee_check
from app.services.tracker_context import TrackerError

router = APIRouter(tags=["trackers"])


@contextmanager
def tracker_errors() -> Iterator[None]:
    try:
        yield
    except TrackerError as exc:
        raise ProblemError(exc.status, exc.detail) from exc


def _card(user_card: UserCard, card: Card) -> CardRef:
    return CardRef(id=user_card.id, name=card.name, nickname=user_card.nickname, color=card.color)


def _window(w: FeeWindow) -> FeeWindowOut:
    return FeeWindowOut(
        start=w.start,
        end=w.end,
        rewards_cents=cents(w.rewards_cents),
        marginal_rewards_cents=cents(w.marginal_rewards_cents),
        credits_cents=w.credits_cents,
        awards_cents=cents(w.awards_cents),
        fee_cents=w.fee_cents,
        simple_net_cents=cents(w.simple_net_cents),
        net_cents=cents(w.net_cents),
    )


@router.get("/cards/{user_card_id}/fee-check", operation_id="getFeeCheck")
async def get_fee_check(
    user_card_id: UUID, user: CurrentUserDep, session: DbSession
) -> FeeCheckResponse:
    """Is the card worth its annual fee? Simple and beyond-next-best, with downgrades."""
    with tracker_errors():
        view = await card_fee_check(session, user.id, user_card_id)
    check = view.check
    return FeeCheckResponse(
        card=_card(view.user_card, view.card),
        as_of=check.as_of,
        next_fee_date=check.next_fee_date,
        next_fee_cents=check.next_fee_cents,
        earns_its_fee=check.earns_its_fee,
        trailing_12_months=_window(check.trailing_12_months),
        cardmember_year=_window(check.cardmember_year),
        downgrades=[
            DowngradeOut(
                slug=o.slug,
                name=o.name,
                color=view.targets[o.slug].card.color,
                fee_cents=o.fee_cents,
                marginal_rewards_cents=cents(o.marginal_rewards_cents),
                benefits_cents=cents(o.benefits_cents),
                net_cents=cents(o.net_cents),
                gain_cents=cents(o.gain_cents),
                notes=view.targets[o.slug].notes,
                reasons=list(view.downgrade_reasons[o.slug]),
            )
            for o in check.downgrades
        ],
        reasons=list(view.reasons),
    )


def _period(s: CreditStatus) -> CreditPeriodOut:
    return CreditPeriodOut(
        period_start=s.period_start,
        period_end=s.period_end,
        used_cents=s.used_cents,
        left_cents=s.left_cents,
        locked=s.locked,
    )


def _credits(data: CardCredits) -> CardCreditsResponse:
    return CardCreditsResponse(
        card=_card(data.user_card, data.card),
        as_of=data.as_of,
        credits=[
            CreditOut(
                key=v.status.key,
                name=v.status.name,
                amount_cents=v.status.amount_cents,
                frequency=v.status.frequency.value,
                every_n_years=v.every_n_years,
                reset_basis=v.status.reset_basis.value,
                period_start=v.status.period_start,
                next_reset=v.status.next_reset,
                used_cents=v.status.used_cents,
                left_cents=v.status.left_cents,
                locked=v.status.locked,
                unlock_spend_cents=v.status.unlock_spend_cents,
                year_spend_cents=v.status.year_spend_cents,
                reasons=list(v.status.reasons),
                history=[_period(h) for h in v.history],
            )
            for v in data.credits
        ],
    )


@router.get("/cards/{user_card_id}/credits", operation_id="getCardCredits")
async def get_card_credits(
    user_card_id: UUID, user: CurrentUserDep, session: DbSession
) -> CardCreditsResponse:
    """The card's statement credits: this period's used and left, the next reset, and
    recent periods."""
    with tracker_errors():
        return _credits(await CreditsService(session, user.id).card_credits(user_card_id))


@router.put("/cards/{user_card_id}/credits/{credit_key}/usage", operation_id="setCreditUsage")
async def set_credit_usage(
    user_card_id: UUID,
    credit_key: str,
    body: CreditUsageIn,
    user: CurrentUserDep,
    session: DbSession,
) -> CardCreditsResponse:
    """Record how much of a credit you used in a period (the current one by default)."""
    with tracker_errors():
        data = await CreditsService(session, user.id).record_usage(
            user_card_id, credit_key, body.period_start, body.used_cents
        )
    return _credits(data)


@router.get("/credits", operation_id="getCreditsOverview")
async def get_credits_overview(user: CurrentUserDep, session: DbSession) -> CreditsOverviewResponse:
    """Every open card's current credits, soonest reset first."""
    as_of, items = await CreditsService(session, user.id).overview()
    return CreditsOverviewResponse(
        as_of=as_of,
        items=[
            CreditOverviewItem(
                card=_card(i.user_card, i.card),
                key=i.status.key,
                name=i.status.name,
                amount_cents=i.status.amount_cents,
                used_cents=i.status.used_cents,
                left_cents=i.status.left_cents,
                locked=i.status.locked,
                period_start=i.status.period_start,
                next_reset=i.status.next_reset,
                days_until_reset=i.days_until_reset,
                resets_soon=i.resets_soon,
            )
            for i in items
        ],
        left_soon_cents=sum(i.status.left_cents for i in items if i.resets_soon),
    )


def _offer(offer: Offer | None, program: str | None) -> BonusOfferOut | None:
    if offer is None:
        return None
    return BonusOfferOut(
        min_spend_cents=offer.min_spend_cents,
        started_on=offer.started_on,
        deadline_on=offer.deadline_on,
        reward_points=offer.points,
        reward_cents=offer.cents,
        program=program if offer.points is not None else None,
        source="yours" if offer.source == "yours" else "catalog",
        match_multiplier=None
        if offer.match_multiplier is None
        else format(offer.match_multiplier.normalize(), "f"),
        match_days=offer.match_days,
    )


def _bonus(view: BonusView) -> SignupBonusResponse:
    p = view.progress
    return SignupBonusResponse(
        card=_card(view.user_card, view.card),
        as_of=view.as_of,
        tracked=view.tracker is not None,
        received_on=view.tracker.received_on if view.tracker else None,
        offer=_offer(view.offer, view.program_name),
        catalog_offer=_offer(view.catalog_offer, view.program_name),
        progress=None
        if p is None
        else BonusProgressOut(
            status=p.status.value,
            progress_cents=p.progress_cents,
            remaining_cents=p.remaining_cents,
            met_on=p.met_on,
            days_left=p.days_left,
            required_daily_cents=p.required_daily_cents,
            required_monthly_cents=p.required_monthly_cents,
            average_daily_cents=p.average_daily_cents,
            average_monthly_cents=p.average_monthly_cents,
            average_window_days=p.average_window_days,
            card_daily_cents=p.card_daily_cents,
            projected_cents=p.projected_cents,
            projected_met_on=p.projected_met_on,
            value_cents=cents(Decimal(p.value_cents)),
            reasons=list(p.reasons),
            match_ends_on=p.match_ends_on,
            match_earned_cents=cents(p.match_earned_cents),
            match_cents=cents(p.match_cents),
        ),
    )


@router.get("/cards/{user_card_id}/signup-bonus", operation_id="getSignupBonus")
async def get_signup_bonus(
    user_card_id: UUID, user: CurrentUserDep, session: DbSession
) -> SignupBonusResponse:
    """Progress toward the card's sign-up bonus: pace, projection, on track or at risk."""
    with tracker_errors():
        return _bonus(await BonusService(session, user.id).view(user_card_id))


@router.put("/cards/{user_card_id}/signup-bonus", operation_id="saveSignupBonus")
async def save_signup_bonus(
    user_card_id: UUID, body: SignupBonusIn, user: CurrentUserDep, session: DbSession
) -> SignupBonusResponse:
    """Start or update tracking (your targeted offer's terms, or mark it received)."""
    with tracker_errors():
        return _bonus(await BonusService(session, user.id).save(user_card_id, body.model_dump()))


@router.delete(
    "/cards/{user_card_id}/signup-bonus",
    operation_id="deleteSignupBonus",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_signup_bonus(user_card_id: UUID, user: CurrentUserDep, session: DbSession) -> None:
    """Stop tracking (the public offer still shows)."""
    with tracker_errors():
        await BonusService(session, user.id).remove(user_card_id)
