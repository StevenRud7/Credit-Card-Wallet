"""Household members: profiles inside one account (PROJECT_BRIEF.md 4.3, 11)."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from uuid import UUID

from fastapi import APIRouter, status

from app.auth.dependencies import CurrentUserDep
from app.db.session import DbSession
from app.errors import ProblemError
from app.models import User
from app.schemas.household import (
    HouseholdMemberIn,
    HouseholdMemberOut,
    HouseholdMemberUpdate,
    HouseholdResponse,
    PoolingNoteOut,
)
from app.services.household import HouseholdError, HouseholdService, MemberSummary
from app.services.recurring import user_today

router = APIRouter(prefix="/household", tags=["household"])


@contextmanager
def household_errors() -> Iterator[None]:
    try:
        yield
    except HouseholdError as exc:
        raise ProblemError(exc.status, exc.detail) from exc


def _member(s: MemberSummary) -> HouseholdMemberOut:
    return HouseholdMemberOut(
        id=s.member.id,
        name=s.member.name,
        is_primary=s.member.is_primary,
        open_cards=s.open_cards,
        total_cards=s.total_cards,
        new_cards_24=s.new_cards_24,
        next_drop_on=s.next_drop_on,
        pooling=[
            PoolingNoteOut(
                user_card_id=UUID(n.user_card_id),
                card_name=n.card_name,
                partner_member_id=n.partner_member_id,
                partner_card_name=n.partner_card_name,
                program=n.program,
                shared=n.shared,
                text=n.text,
            )
            for n in s.pooling
        ],
    )


async def _summaries(session: DbSession, user_id: UUID) -> list[MemberSummary]:
    user = await session.get(User, user_id)
    on = user_today(user.timezone if user else "UTC")
    return await HouseholdService(session, user_id).summaries(on)


async def _one(session: DbSession, user_id: UUID, member_id: UUID) -> HouseholdMemberOut:
    return next(_member(s) for s in await _summaries(session, user_id) if s.member.id == member_id)


@router.get("/members", operation_id="listHouseholdMembers")
async def list_members(user: CurrentUserDep, session: DbSession) -> HouseholdResponse:
    """Members with their card counts, new cards in 24 months and household pooling."""
    return HouseholdResponse(members=[_member(s) for s in await _summaries(session, user.id)])


@router.post("/members", operation_id="addHouseholdMember", status_code=status.HTTP_201_CREATED)
async def add_member(
    body: HouseholdMemberIn, user: CurrentUserDep, session: DbSession
) -> HouseholdMemberOut:
    with household_errors():
        member = await HouseholdService(session, user.id).add(body.name)
    return await _one(session, user.id, member.id)


@router.patch("/members/{member_id}", operation_id="updateHouseholdMember")
async def update_member(
    member_id: UUID, body: HouseholdMemberUpdate, user: CurrentUserDep, session: DbSession
) -> HouseholdMemberOut:
    with household_errors():
        await HouseholdService(session, user.id).rename(member_id, body.name)
    return await _one(session, user.id, member_id)


@router.delete(
    "/members/{member_id}",
    operation_id="removeHouseholdMember",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def remove_member(member_id: UUID, user: CurrentUserDep, session: DbSession) -> None:
    """Only a member with no cards, spending or bills; never the primary member."""
    with household_errors():
        await HouseholdService(session, user.id).remove(member_id)
