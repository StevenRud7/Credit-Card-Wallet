"""Household members: profiles inside one account, not logins (PROJECT_BRIEF.md 4.3).

Each member has their own cards, applications, credit profile and plan. Every account has
exactly one primary member, which can't be removed. A member can be removed only when
nothing of theirs would be lost: no cards, spending or recurring bills (their credit
profile, applications and planned cards go with them).

Pooling across members follows the issuer (PROJECT_BRIEF.md 17.5): a card pools into a
program through another member's card only when the pooling rule allows the household.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain import planner as p
from app.domain import types as d
from app.domain.earn import pooling_partners
from app.models import HouseholdMember, RecurringExpense, Transaction, UserCard
from app.models.enums import UserCardStatus
from app.repositories.wallet import HouseholdMemberRepository
from app.security.redaction import contains_sensitive_number
from app.services.engine_loader import load_context, load_wallet
from app.services.planner import PlannerService

MAX_MEMBERS = 10


class HouseholdError(Exception):
    def __init__(self, status: int, detail: str) -> None:
        super().__init__(detail)
        self.status = status
        self.detail = detail


@dataclass(frozen=True, slots=True)
class PoolingNote:
    user_card_id: str
    card_name: str
    # Whose card unlocks (or would unlock) the pooling.
    partner_member_id: UUID
    partner_card_name: str
    program: str
    shared: bool
    text: str


@dataclass(frozen=True, slots=True)
class MemberSummary:
    member: HouseholdMember
    open_cards: int
    total_cards: int
    new_cards_24: int
    # When the oldest of those stops counting (None: no new cards).
    next_drop_on: date | None
    pooling: tuple[PoolingNote, ...]


def _clean_name(name: str) -> str:
    cleaned = " ".join(name.split())
    if not cleaned:
        raise HouseholdError(422, "Give the member a name.")
    if contains_sensitive_number(cleaned):
        raise HouseholdError(422, "A name can't contain card or account numbers.")
    return cleaned


def pooling_notes(
    wallet: list[d.WalletCard], ctx: d.EngineContext, names: dict[str, str], on: date
) -> list[PoolingNote]:
    """Cards whose pooling depends on another member's card (none within the member)."""
    notes: list[PoolingNote] = []
    for w in wallet:
        if not w.is_open_on(on) or w.member_id is None:
            continue
        for rule in w.card.pooling:
            own = [x for x in wallet if x.member_id == w.member_id]
            if pooling_partners(w, rule, own, on):
                break
            others = [
                x
                for x in wallet
                if x.member_id != w.member_id
                and x.card.slug in rule.requires_any
                and x.is_open_on(on)
            ]
            if not others:
                continue
            partner = others[0]
            program = ctx.programs.get(rule.pools_into)
            program_name = program.name if program else rule.pools_into
            whose = f"{names.get(partner.member_id or '', 'another member')}'s {partner.label}"
            text = (
                f"{w.label} points pool into {program_name} through {whose}."
                if rule.household
                else f"{w.label} doesn't pool with {whose}: the issuer doesn't allow "
                f"{program_name} sharing between household members."
            )
            notes.append(
                PoolingNote(
                    w.id,
                    w.label,
                    UUID(str(partner.member_id)),
                    partner.label,
                    rule.pools_into,
                    rule.household,
                    text,
                )
            )
            break
    return notes


class HouseholdService:
    def __init__(self, session: AsyncSession, user_id: UUID) -> None:
        self.session = session
        self.user_id = user_id
        self.members = HouseholdMemberRepository(session, user_id)

    async def _all(self) -> list[HouseholdMember]:
        rows = (
            await self.session.execute(
                select(HouseholdMember)
                .where(HouseholdMember.user_id == self.user_id)
                .order_by(HouseholdMember.is_primary.desc(), HouseholdMember.created_at)
            )
        ).scalars()
        return list(rows)

    async def summaries(self, on: date) -> list[MemberSummary]:
        members = await self._all()
        histories = await PlannerService(self.session, self.user_id).histories()
        counts: dict[UUID, tuple[int, int]] = {}
        for member_id, status in (
            await self.session.execute(
                select(UserCard.member_id, UserCard.status).where(UserCard.user_id == self.user_id)
            )
        ).all():
            open_, total = counts.get(member_id, (0, 0))
            counts[member_id] = (open_ + (status is UserCardStatus.OPEN), total + 1)
        wallet = await load_wallet(self.session, self.user_id)
        ctx = await load_context(self.session, self.user_id)
        names = {str(m.id): m.name for m in members}
        notes = pooling_notes(wallet, ctx, names, on)
        card_member = {w.id: w.member_id for w in wallet}
        out: list[MemberSummary] = []
        for m in members:
            opens = p.new_accounts(
                histories.get(m.id, p.History()), on, 24, frozenset({p.CardKind.PERSONAL})
            )
            open_, total = counts.get(m.id, (0, 0))
            out.append(
                MemberSummary(
                    member=m,
                    open_cards=open_,
                    total_cards=total,
                    new_cards_24=len(opens),
                    next_drop_on=p.rules.window_end(opens[0], {"months": 24}) if opens else None,
                    pooling=tuple(n for n in notes if card_member[n.user_card_id] == str(m.id)),
                )
            )
        return out

    async def add(self, name: str) -> HouseholdMember:
        if len(await self._all()) >= MAX_MEMBERS:
            raise HouseholdError(409, f"A household can have at most {MAX_MEMBERS} members.")
        member = await self.members.add(HouseholdMember(name=_clean_name(name), is_primary=False))
        await self.session.commit()
        return member

    async def rename(self, member_id: UUID, name: str) -> HouseholdMember:
        member = await self.members.get(member_id)
        if member is None:
            raise HouseholdError(404, "Household member not found.")
        member.name = _clean_name(name)
        await self.session.commit()
        return member

    async def remove(self, member_id: UUID) -> None:
        member = await self.members.get(member_id)
        if member is None:
            raise HouseholdError(404, "Household member not found.")
        if member.is_primary:
            raise HouseholdError(409, "The primary member can't be removed.")
        for model, what in (
            (UserCard, "cards"),
            (Transaction, "spending"),
            (RecurringExpense, "recurring bills"),
        ):
            used = (
                await self.session.execute(
                    select(func.count())
                    .select_from(model)
                    .where(model.user_id == self.user_id, model.member_id == member_id)
                )
            ).scalar_one()
            if used:
                raise HouseholdError(
                    409, f"{member.name} still has {what}. Move or remove them first."
                )
        await self.members.delete(member_id)
        await self.session.commit()
