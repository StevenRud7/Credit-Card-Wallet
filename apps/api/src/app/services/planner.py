"""Next-card planner: credit profiles, applications and the plan (PROJECT_BRIEF.md 4.3, 8.12).

The pure planner (`app.domain.planner`) does the work; this module loads its inputs:
- the member's history: their wallet cards (product changes don't count as new accounts;
  "counts toward 5/24" off leaves a card out of every count) and their applications;
- issuer rules from `issuer_rules` (verified rules are enforced, the rest are cautions);
- candidates: verified personal catalog cards open to new applicants that the member
  doesn't hold open (closed cards stay candidates, so bonus rules can apply);
- values: fit against EVERY household card (the household's spending is shared; the new
  card belongs to the member, so pooling follows the issuer's household rules), over the
  last 12 months of the household's spending, compacted per month, scaled to a year when
  there is less. Until about 3 months are logged, a blend with a typical household's
  spending is used instead (`domain.spending_basis`), so card rates still count.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain import planner as p
from app.domain.planner.schedule import (
    DEFAULT_MAX_PER_YEAR,
    DEFAULT_PAUSE_MONTHS,
    DEFAULT_SPACING_DAYS,
)
from app.domain.planner.value import compact
from app.domain.spending_basis import SpendingBasis, spending_basis
from app.domain.typical_spending import TYPICAL_YEARLY_CENTS
from app.models import (
    ApplicationHistory,
    Card,
    CardFee,
    CreditProfile,
    HouseholdMember,
    Issuer,
    IssuerRule,
    UserCard,
)
from app.models.enums import (
    ApplicationResult,
    CardKind,
    CardStatus,
    DataStatus,
    LoanType,
    ScoreRange,
    UserCardStatus,
)
from app.repositories.catalog import in_force
from app.repositories.planning import ApplicationRepository, CreditProfileRepository
from app.repositories.wallet import HouseholdMemberRepository
from app.security.redaction import contains_sensitive_number
from app.services.engine_loader import load_card_terms, load_context, load_wallet
from app.services.rewards import engine_transactions

# Only the most valuable candidates are valued again after each planned card.
REVALUE_TOP = 8
PLAN_MONTHS = (12, 24)


class PlannerError(Exception):
    def __init__(self, status: int, detail: str) -> None:
        super().__init__(detail)
        self.status = status
        self.detail = detail


@dataclass(frozen=True, slots=True)
class ProfileView:
    member: HouseholdMember
    score_range: ScoreRange
    loan_type: LoanType | None
    loan_date: date | None
    pause_months: int
    max_new_per_year: int
    spacing_days: int
    saved: bool

    def settings(self) -> p.PlannerSettings:
        return p.PlannerSettings(
            score_range=None if self.score_range is ScoreRange.UNKNOWN else self.score_range.value,
            loan_date=self.loan_date,
            loan_type=self.loan_type.value if self.loan_type else None,
            pause_months=self.pause_months,
            max_new_per_year=self.max_new_per_year,
            spacing_days=self.spacing_days,
        )


@dataclass(frozen=True, slots=True)
class ApplicationRow:
    application: ApplicationHistory
    member: HouseholdMember
    card: Card | None
    issuer: Issuer | None


@dataclass(frozen=True, slots=True)
class CardInfo:
    card: Card
    issuer: Issuer
    annual_fee_cents: int | None


@dataclass(frozen=True, slots=True)
class PlanResult:
    member: HouseholdMember
    profile: ProfileView
    plan: p.Plan
    cards: dict[str, CardInfo]
    # The generic "x/24" count: counted personal cards opened in the last 24 months.
    new_cards_24: int
    basis: SpendingBasis


def _check_text(value: str | None, field: str) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    if contains_sensitive_number(cleaned):
        raise PlannerError(422, f"{field} can't contain card or account numbers.")
    return cleaned or None


class PlannerService:
    def __init__(self, session: AsyncSession, user_id: UUID) -> None:
        self.session = session
        self.user_id = user_id
        self.members = HouseholdMemberRepository(session, user_id)
        self.profiles = CreditProfileRepository(session, user_id)
        self.applications = ApplicationRepository(session, user_id)

    # ---- members

    async def member(self, member_id: UUID | None) -> HouseholdMember:
        """The given member, or the primary one. Another user's member is not found."""
        if member_id is not None:
            member = await self.members.get(member_id)
        else:
            member = (
                await self.session.execute(
                    select(HouseholdMember).where(
                        HouseholdMember.user_id == self.user_id,
                        HouseholdMember.is_primary.is_(True),
                    )
                )
            ).scalar_one_or_none()
        if member is None:
            raise PlannerError(404, "Household member not found.")
        return member

    # ---- profile

    async def profile(self, member_id: UUID | None) -> ProfileView:
        member = await self.member(member_id)
        row = await self.profiles.for_member(member.id)
        if row is None:
            return ProfileView(
                member,
                ScoreRange.UNKNOWN,
                None,
                None,
                DEFAULT_PAUSE_MONTHS,
                DEFAULT_MAX_PER_YEAR,
                DEFAULT_SPACING_DAYS,
                saved=False,
            )
        return ProfileView(
            member,
            row.score_range,
            row.upcoming_loan_type,
            row.upcoming_loan_date,
            row.pause_months_before_loan,
            row.max_new_cards_per_year,
            row.spacing_days,
            saved=True,
        )

    async def save_profile(self, member_id: UUID | None, data: dict[str, Any]) -> ProfileView:
        member = await self.member(member_id)
        if (data.get("loan_type") is None) != (data.get("loan_date") is None):
            raise PlannerError(422, "Give both the loan type and its date, or neither.")
        row = await self.profiles.for_member(member.id)
        if row is None:
            row = await self.profiles.add(CreditProfile(member_id=member.id))
        row.score_range = ScoreRange(data["score_range"])
        row.upcoming_loan_type = LoanType(data["loan_type"]) if data.get("loan_type") else None
        row.upcoming_loan_date = data.get("loan_date")
        row.pause_months_before_loan = data["pause_months"]
        row.max_new_cards_per_year = data["max_new_per_year"]
        row.spacing_days = data["spacing_days"]
        await self.session.commit()
        return await self.profile(member.id)

    # ---- applications

    async def list_applications(self, member_id: UUID | None) -> list[ApplicationRow]:
        members = (
            [await self.member(member_id)]
            if member_id is not None
            else list(await self.members.list(limit=1000))
        )
        by_id = {m.id: m for m in members}
        rows = await self.applications.for_members(list(by_id))
        return await self._application_rows(rows, by_id)

    async def _application_rows(
        self, rows: Any, members: dict[UUID, HouseholdMember]
    ) -> list[ApplicationRow]:
        card_ids = {r.card_id for r in rows if r.card_id}
        cards = {
            c.id: c
            for c in (
                (await self.session.execute(select(Card).where(Card.id.in_(card_ids))))
                .scalars()
                .all()
                if card_ids
                else []
            )
        }
        issuer_ids = {r.issuer_id for r in rows if r.issuer_id} | {
            c.issuer_id for c in cards.values()
        }
        issuers = {
            i.id: i
            for i in (
                (await self.session.execute(select(Issuer).where(Issuer.id.in_(issuer_ids))))
                .scalars()
                .all()
                if issuer_ids
                else []
            )
        }
        out: list[ApplicationRow] = []
        for r in rows:
            card = cards.get(r.card_id) if r.card_id else None
            issuer_id = card.issuer_id if card else r.issuer_id
            out.append(
                ApplicationRow(
                    r, members[r.member_id], card, issuers.get(issuer_id) if issuer_id else None
                )
            )
        return out

    async def add_application(self, data: dict[str, Any], today: date) -> ApplicationRow:
        member = await self.member(data.get("member_id"))
        applied_on: date = data["applied_on"]
        bonus_on: date | None = data.get("bonus_received_on")
        if applied_on > today:
            raise PlannerError(422, "The application date can't be in the future.")
        if bonus_on is not None and (bonus_on < applied_on or bonus_on > today):
            raise PlannerError(
                422, "The bonus date must be between the application date and today."
            )
        result = ApplicationResult(data.get("result") or "approved")
        if bonus_on is not None and result is not ApplicationResult.APPROVED:
            raise PlannerError(422, "Only an approved application can have a bonus date.")
        card_id: UUID | None = None
        issuer_id: UUID | None = None
        text = _check_text(data.get("card_text"), "The card name")
        if data.get("card_slug"):
            card = (
                await self.session.execute(select(Card).where(Card.slug == data["card_slug"]))
            ).scalar_one_or_none()
            if card is None:
                raise PlannerError(422, "Choose a card from the catalog, or type its name.")
            card_id, issuer_id = card.id, card.issuer_id
        elif text:
            if data.get("issuer_slug"):
                issuer = (
                    await self.session.execute(
                        select(Issuer).where(Issuer.slug == data["issuer_slug"])
                    )
                ).scalar_one_or_none()
                if issuer is None:
                    raise PlannerError(422, "Unknown issuer.")
                issuer_id = issuer.id
        else:
            raise PlannerError(422, "Choose a card from the catalog, or type its name.")
        row = await self.applications.add(
            ApplicationHistory(
                member_id=member.id,
                card_id=card_id,
                card_text=None if card_id else text,
                issuer_id=issuer_id,
                applied_on=applied_on,
                result=result,
                bonus_received_on=bonus_on,
            )
        )
        await self.session.commit()
        return (await self._application_rows([row], {member.id: member}))[0]

    async def delete_application(self, application_id: UUID) -> None:
        if not await self.applications.delete(application_id):
            raise PlannerError(404, "Application not found.")
        await self.session.commit()

    # ---- history and plan

    async def histories(self) -> dict[UUID, p.History]:
        """Every member's history (wallet cards + applications) for the issuer rules."""
        cards = (
            await self.session.execute(
                select(UserCard, Card, Issuer)
                .join(Card, UserCard.card_id == Card.id)
                .join(Issuer, Card.issuer_id == Issuer.id)
                .where(UserCard.user_id == self.user_id)
            )
        ).all()
        accounts: dict[UUID, list[p.Account]] = {}
        for uc, card, issuer in cards:
            accounts.setdefault(uc.member_id, []).append(
                p.Account(
                    p.Product(card.slug, card.name, issuer.slug, p.CardKind(card.card_kind.value)),
                    uc.opened_on,
                    uc.closed_on if uc.status is not UserCardStatus.OPEN else None,
                    # A product change isn't a new account.
                    counts_toward_new_accounts=uc.counts_toward_524
                    and uc.product_changed_from_user_card_id is None,
                )
            )
        members = {m.id: m for m in await self.members.list(limit=1000)}
        apps: dict[UUID, list[p.Application]] = {}
        for row in await self._application_rows(
            await self.applications.for_members(list(members)), members
        ):
            a = row.application
            product = (
                p.Product(
                    row.card.slug,
                    row.card.name,
                    row.issuer.slug if row.issuer else None,
                    p.CardKind(row.card.card_kind.value),
                )
                if row.card
                else p.Product(None, a.card_text or "Card", row.issuer.slug if row.issuer else None)
            )
            apps.setdefault(a.member_id, []).append(
                p.Application(
                    a.applied_on, p.ApplicationResult(a.result.value), product, a.bonus_received_on
                )
            )
        return {mid: p.build_history(accounts.get(mid, []), apps.get(mid, [])) for mid in members}

    async def _rules(self) -> list[p.IssuerRule]:
        rows = (
            await self.session.execute(
                select(IssuerRule, Issuer.slug)
                .join(Issuer, IssuerRule.issuer_id == Issuer.id)
                .order_by(IssuerRule.slug)
            )
        ).all()
        return [
            p.IssuerRule(
                slug=r.slug,
                issuer=issuer,
                name=r.name,
                rule_type=r.rule_type.value,
                params=r.params,
                scope=r.scope,
                explanation=r.explanation,
                enforced=r.data_status is DataStatus.VERIFIED,
            )
            for r, issuer in rows
        ]

    async def _candidates(self, member_id: UUID, today: date) -> dict[str, CardInfo]:
        held = set(
            (
                await self.session.execute(
                    select(UserCard.card_id).where(
                        UserCard.user_id == self.user_id,
                        UserCard.member_id == member_id,
                        UserCard.status == UserCardStatus.OPEN,
                    )
                )
            )
            .scalars()
            .all()
        )
        rows = (
            await self.session.execute(
                select(Card, Issuer)
                .join(Issuer, Card.issuer_id == Issuer.id)
                .where(
                    Card.data_status == DataStatus.VERIFIED,
                    Card.card_kind == CardKind.PERSONAL,
                    Card.status == CardStatus.AVAILABLE,
                )
                .order_by(Card.slug)
            )
        ).all()
        fees = {
            f.card_id: f.annual_fee_cents
            for f in (
                await self.session.execute(select(CardFee).where(in_force(CardFee, today)))
            ).scalars()
        }
        return {
            card.slug: CardInfo(card, issuer, fees.get(card.id))
            for card, issuer in rows
            if card.id not in held
        }

    async def plan(self, member_id: UUID | None, months: int, today: date) -> PlanResult:
        if months not in PLAN_MONTHS:
            raise PlannerError(422, "Plan 12 or 24 months.")
        profile = await self.profile(member_id)
        member = profile.member
        history = (await self.histories()).get(member.id, p.History())
        candidates = await self._candidates(member.id, today)
        terms = await load_card_terms(self.session, [c.card.id for c in candidates.values()])
        by_slug = {t.slug: t for t in terms.values()}
        wallet = await load_wallet(self.session, self.user_id)
        ctx = await load_context(self.session, self.user_id)
        txns = compact(await engine_transactions(self.session, self.user_id, today))
        basis = spending_basis(txns, today, TYPICAL_YEARLY_CENTS)
        if basis.profile is not None:
            spending = p.yearly_spending(None, basis.profile, today)
            valuer = p.fit_valuer(
                by_slug,
                wallet,
                ctx,
                today,
                member_id=str(member.id),
                profile=basis.profile,
                revalue_top=REVALUE_TOP,
            )
        else:
            spending = p.yearly_spending(txns, None, today)
            valuer = p.fit_valuer(
                by_slug,
                wallet,
                ctx,
                today,
                member_id=str(member.id),
                transactions=txns,
                scale=spending.scale,
                revalue_top=REVALUE_TOP,
            )
        result = p.plan(
            candidates=[
                p.Candidate(
                    p.Product(info.card.slug, info.card.name, info.issuer.slug, p.CardKind.PERSONAL)
                )
                for info in candidates.values()
                if info.card.slug in by_slug
            ],
            valuer=valuer,
            history=history,
            rules=await self._rules(),
            settings=profile.settings(),
            as_of=today,
            months=months,
            yearly_spend_cents=spending.yearly_cents,
        )
        count = len(p.new_accounts(history, today, 24, frozenset({p.CardKind.PERSONAL})))
        return PlanResult(member, profile, result, candidates, count, basis)
