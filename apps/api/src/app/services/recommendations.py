"""Recommendations: fit analysis, what-if and the ecosystem view (PROJECT_BRIEF.md 4.3,
8.10-8.11) for one household member.

The engine does the work (`domain.fit`, `domain.ecosystem`); this module loads its inputs:
- the member's wallet cards; other members' cards go in as `household` (pooling only);
- spending: the member's transactions over the last 12 months, or a spending profile
  (category slug -> yearly cents) the user enters. Fit and what-if use the spending basis
  (`domain.spending_basis`): until about 3 months are logged, values blend in a typical
  household's spending so card rates still count (`basis="logged"` turns that off);
- candidate terms: verified, personal catalog cards only, loaded once per request.

"Today" is the user's own date (their time zone).
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain import types as d
from app.domain.compare import RateComparison, compare_rates, rate_categories
from app.domain.ecosystem import Ecosystem, ecosystem
from app.domain.fit import Fit, WhatIf, analysis_period, fit, what_if
from app.domain.spending_basis import SpendingBasis, spending_basis
from app.domain.typical_spending import TYPICAL_YEARLY_CENTS
from app.models import (
    Card,
    Category,
    HouseholdMember,
    Issuer,
    Merchant,
    Network,
    RewardProgram,
    Transaction,
    User,
)
from app.models.enums import CardKind, DataStatus
from app.repositories.wallet import HouseholdMemberRepository
from app.services.engine_loader import load_card_terms, load_context, load_wallet
from app.services.recurring import user_today

MAX_CANDIDATES = 10


class RecommendationError(Exception):
    def __init__(self, status: int, detail: str) -> None:
        super().__init__(detail)
        self.status = status
        self.detail = detail


@dataclass(frozen=True, slots=True)
class CatalogInfo:
    """What the UI shows about a catalog card (never issuer art)."""

    slug: str
    name: str
    issuer: str
    network: str
    color: str
    program_slug: str
    last_verified_on: date | None


@dataclass(frozen=True, slots=True)
class CategoryShare:
    """One spending category in a fit: how the candidate changes it (overlap visual)."""

    category: str
    spend_cents: int
    # Purchases the candidate wins (it beats the current best card).
    won_cents: int
    before_cents: Decimal
    after_cents: Decimal
    # The wallet card that earned the most on it before (None: nothing earned).
    best_before: str | None

    @property
    def gain_cents(self) -> Decimal:
        return self.after_cents - self.before_cents


@dataclass(frozen=True, slots=True)
class FitResult:
    card: CatalogInfo
    fit: Fit
    categories: tuple[CategoryShare, ...]
    reasons: tuple[str, ...]
    # Rates per category against the member's best card, regardless of spending.
    rates: RateComparison


@dataclass(frozen=True, slots=True)
class Setup:
    """Everything one request needs, loaded once."""

    today: date
    member: HouseholdMember
    ctx: d.EngineContext
    wallet: list[d.WalletCard]
    household: list[d.WalletCard]
    # Wallet card id -> member name, for every card in the household.
    member_names: dict[str, str]
    transactions: list[d.Transaction] | None
    profile: dict[str, int] | None
    category_names: dict[str, str]
    # How the spending above was chosen (a blend is passed on as `profile`).
    basis: SpendingBasis

    @property
    def source(self) -> str:
        return self.basis.source


@dataclass(frozen=True, slots=True)
class FitReport:
    setup: Setup
    results: list[FitResult]


@dataclass(frozen=True, slots=True)
class WhatIfReport:
    setup: Setup
    result: WhatIf
    added: list[tuple[str, CatalogInfo]]  # (simulated card id, catalog card)
    removed: list[str]
    # Catalog slug -> generic card color, for the wallet's cards.
    colors: dict[str, str]
    reasons: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class EcosystemReport:
    setup: Setup
    result: Ecosystem
    programs: dict[str, RewardProgram]
    card_names: dict[str, str]  # catalog slug -> name (opportunity requirements)
    reasons: tuple[str, ...]


class RecommendationService:
    def __init__(self, session: AsyncSession, user_id: UUID) -> None:
        self.session = session
        self.user_id = user_id
        self.members = HouseholdMemberRepository(session, user_id)

    # ---- loading ----

    async def _member(self, member_id: UUID | None) -> HouseholdMember:
        if member_id is not None:
            member = await self.members.get(member_id)
            if member is None:
                raise RecommendationError(404, "Household member not found.")
            return member
        member = (
            await self.session.execute(
                select(HouseholdMember).where(
                    HouseholdMember.user_id == self.user_id, HouseholdMember.is_primary.is_(True)
                )
            )
        ).scalar_one_or_none()
        if member is None:
            raise RecommendationError(409, "Your account has no household member yet.")
        return member

    async def _today(self) -> date:
        user = await self.session.get(User, self.user_id)
        return user_today(user.timezone if user else "UTC")

    async def _member_transactions(
        self, member_id: UUID, start: date, end: date
    ) -> list[d.Transaction]:
        cat_slug = dict((await self.session.execute(select(Category.id, Category.slug))).all())
        merchants = {
            mid: (slug, default)
            for mid, slug, default in (
                await self.session.execute(
                    select(Merchant.id, Merchant.slug, Merchant.default_category_id)
                )
            ).all()
        }
        rows = (
            (
                await self.session.execute(
                    select(Transaction).where(
                        Transaction.user_id == self.user_id,
                        Transaction.member_id == member_id,
                        Transaction.occurred_on >= start,
                        Transaction.occurred_on <= end,
                    )
                )
            )
            .scalars()
            .all()
        )
        out: list[d.Transaction] = []
        for tx in rows:
            merchant = merchants.get(tx.merchant_id) if tx.merchant_id else None
            out.append(
                d.Transaction(
                    id=str(tx.id),
                    user_card_id=str(tx.user_card_id) if tx.user_card_id else None,
                    spend=d.Spend(
                        occurred_on=tx.occurred_on,
                        amount_cents=tx.amount_cents,
                        category=cat_slug[tx.category_id],
                        merchant=merchant[0] if merchant else None,
                        merchant_category=cat_slug.get(merchant[1]) if merchant else None,
                        via_portal=tx.via_portal,
                        apple_pay=tx.paid_with_apple_pay,
                    ),
                )
            )
        return out

    async def _setup(
        self, member_id: UUID | None, profile: Mapping[str, int] | None, *, blend: bool = False
    ) -> Setup:
        """`blend`: use the spending basis (typical spending while little is logged)."""
        member = await self._member(member_id)
        today = await self._today()
        categories = dict((await self.session.execute(select(Category.slug, Category.name))).all())
        clean_profile: dict[str, int] | None = None
        if profile is not None:
            unknown = sorted(set(profile) - set(categories))
            if unknown:
                raise RecommendationError(422, f"Unknown spending categories: {', '.join(unknown)}")
            if any(v < 0 for v in profile.values()):
                raise RecommendationError(422, "Yearly spending can't be negative.")
            clean_profile = {k: v for k, v in profile.items() if v > 0}

        everyone = await load_wallet(self.session, self.user_id)
        names = dict(
            (
                await self.session.execute(
                    select(HouseholdMember.id, HouseholdMember.name).where(
                        HouseholdMember.user_id == self.user_id
                    )
                )
            ).all()
        )
        member_names = {w.id: names.get(UUID(w.member_id), "") for w in everyone if w.member_id}
        mine = str(member.id)
        transactions = None
        if clean_profile is None:
            start, end = analysis_period(today)
            transactions = await self._member_transactions(member.id, start, end)
        basis = spending_basis(transactions, today, TYPICAL_YEARLY_CENTS, profile=clean_profile)
        if not blend and basis.uses_typical:
            basis = SpendingBasis("transactions", basis.logged_days, Decimal(1), None)
        if basis.uses_typical:
            transactions, clean_profile = None, basis.profile
        return Setup(
            today=today,
            member=member,
            ctx=await load_context(self.session, self.user_id),
            wallet=[w for w in everyone if w.member_id == mine],
            household=[w for w in everyone if w.member_id != mine],
            member_names=member_names,
            transactions=transactions,
            profile=clean_profile,
            category_names=categories,
            basis=basis,
        )

    async def _candidates(self, slugs: Sequence[str]) -> list[tuple[CatalogInfo, d.CardTerms]]:
        """Verified personal cards, in the order given (duplicates dropped)."""
        wanted = list(dict.fromkeys(slugs))
        if len(wanted) > MAX_CANDIDATES:
            raise RecommendationError(422, f"Compare at most {MAX_CANDIDATES} cards at a time.")
        if not wanted:
            return []
        rows = (
            await self.session.execute(
                select(Card, Issuer.name, Network.name, RewardProgram.slug)
                .join(Issuer, Card.issuer_id == Issuer.id)
                .join(Network, Card.network_id == Network.id)
                .join(RewardProgram, Card.program_id == RewardProgram.id)
                .where(
                    Card.slug.in_(wanted),
                    Card.data_status == DataStatus.VERIFIED,
                    Card.card_kind == CardKind.PERSONAL,
                )
            )
        ).all()
        by_slug = {
            card.slug: (card, issuer, network, program) for card, issuer, network, program in rows
        }
        missing = [s for s in wanted if s not in by_slug]
        if missing:
            raise RecommendationError(
                422,
                "Only verified personal cards from the catalog can be compared. "
                f"Not available: {', '.join(missing)}",
            )
        terms = await load_card_terms(self.session, (by_slug[s][0].id for s in wanted))
        out: list[tuple[CatalogInfo, d.CardTerms]] = []
        for slug in wanted:
            card, issuer, network, program = by_slug[slug]
            info = CatalogInfo(
                slug=card.slug,
                name=card.name,
                issuer=issuer,
                network=network,
                color=card.color,
                program_slug=program,
                last_verified_on=card.last_verified_on,
            )
            out.append((info, terms[card.id]))
        return out

    # ---- fit ----

    async def fit(
        self,
        slugs: Sequence[str],
        *,
        profile: Mapping[str, int] | None,
        usage_pct: Decimal,
        member_id: UUID | None,
        blend: bool = True,
    ) -> FitReport:
        if not slugs:
            raise RecommendationError(422, "Choose at least one card.")
        setup = await self._setup(member_id, profile, blend=blend)
        candidates = await self._candidates(slugs)
        member = str(setup.member.id)
        fits: list[tuple[CatalogInfo, d.CardTerms, Fit, tuple[CategoryShare, ...]]] = []
        for info, terms in candidates:
            try:
                f = fit(
                    terms,
                    setup.wallet,
                    setup.ctx,
                    setup.today,
                    transactions=setup.transactions,
                    profile=setup.profile,
                    household=setup.household,
                    usage_pct=usage_pct,
                    member_id=str(setup.member.id),
                )
            except ValueError as exc:
                raise RecommendationError(422, str(exc)) from exc
            fits.append((info, terms, f, _category_shares(f.what_if, setup)))
        # One category list for every candidate, so two cards line up row by row.
        spend: dict[str, int] = defaultdict(int)
        for _, _, _, shares in fits[:1]:
            for c in shares:
                spend[c.category] += c.spend_cents
        top_level = sorted(
            (c for c, parent in setup.ctx.category_parents.items() if parent is None),
            key=lambda c: setup.category_names.get(c, c),
        )
        categories = rate_categories(
            top_level,
            [terms for _, terms, _, _ in fits],
            setup.wallet,
            setup.today,
            spent=sorted(c for c, v in spend.items() if v > 0),
        )
        results = [
            FitResult(
                card=info,
                fit=f,
                categories=shares,
                reasons=f.reasons,
                rates=compare_rates(
                    terms,
                    setup.wallet,
                    setup.ctx,
                    setup.today,
                    categories,
                    spend=spend,
                    household=setup.household,
                    member_id=member,
                ),
            )
            for info, terms, f, shares in fits
        ]
        return FitReport(setup=setup, results=results)

    # ---- what-if ----

    async def what_if(
        self,
        add: Sequence[str],
        remove: Sequence[UUID],
        *,
        profile: Mapping[str, int] | None,
        usage_pct: Decimal,
        member_id: UUID | None,
        blend: bool = True,
    ) -> WhatIfReport:
        setup = await self._setup(member_id, profile, blend=blend)
        candidates = await self._candidates(add)
        own = {w.id for w in setup.wallet}
        removed = [str(r) for r in dict.fromkeys(remove)]
        unknown = [r for r in removed if r not in own]
        if unknown:
            raise RecommendationError(422, "You can only remove cards from this member's wallet.")
        try:
            result = what_if(
                setup.wallet,
                setup.ctx,
                setup.today,
                transactions=setup.transactions,
                profile=setup.profile,
                added=[terms for _, terms in candidates],
                removed=removed,
                household=setup.household,
                usage_pct=usage_pct,
                member_id=str(setup.member.id),
            )
        except ValueError as exc:
            raise RecommendationError(422, str(exc)) from exc
        added = list(zip(result.added_ids, (info for info, _ in candidates), strict=True))
        slugs = {w.card.slug for w in setup.wallet}
        colors = (
            dict(
                (
                    await self.session.execute(
                        select(Card.slug, Card.color).where(Card.slug.in_(slugs))
                    )
                ).all()
            )
            if slugs
            else {}
        )
        return WhatIfReport(
            setup=setup,
            result=result,
            added=added,
            removed=removed,
            colors=colors,
            reasons=result.reasons,
        )

    # ---- ecosystem ----

    async def ecosystem(self, member_id: UUID | None) -> EcosystemReport:
        setup = await self._setup(member_id, None)
        result = ecosystem(
            setup.wallet,
            setup.ctx,
            setup.today,
            transactions=setup.transactions,
            household=setup.household,
        )
        wanted = {p.program for p in result.programs}
        for link in result.links:
            wanted |= {link.from_program, link.into_program}
        for o in result.opportunities:
            wanted |= {o.from_program, o.into_program}
        programs = {
            p.slug: p
            for p in (
                await self.session.execute(
                    select(RewardProgram).where(RewardProgram.slug.in_(wanted))
                )
            ).scalars()
        }
        needed = {s for o in result.opportunities for s in o.needs_any}
        card_names = (
            dict(
                (
                    await self.session.execute(
                        select(Card.slug, Card.name).where(Card.slug.in_(needed))
                    )
                ).all()
            )
            if needed
            else {}
        )
        return EcosystemReport(
            setup=setup,
            result=result,
            programs=programs,
            card_names=card_names,
            reasons=result.reasons,
        )


def _category_shares(w: WhatIf, setup: Setup) -> tuple[CategoryShare, ...]:
    """Per spending category: spend, what the added card wins, value before and after."""
    added = set(w.added_ids)
    spend: dict[str, int] = defaultdict(int)
    won: dict[str, int] = defaultdict(int)
    for r in w.after_simulation.routed:
        if r.amount_cents > 0:
            spend[r.category] += r.amount_cents
            if r.user_card_id in added:
                won[r.category] += r.amount_cents
    best: dict[str, dict[str, Decimal]] = defaultdict(lambda: defaultdict(Decimal))
    for r in w.before_simulation.routed:
        if r.user_card_id is not None:
            best[r.category][r.user_card_id] += r.value_cents
    labels = {c.id: c.label for c in setup.wallet}
    before, after = w.before_simulation.value_by_category, w.after_simulation.value_by_category
    out: list[CategoryShare] = []
    for category in sorted(spend.keys() | before.keys() | after.keys()):
        by_card = best.get(category, {})
        top = max(by_card.items(), key=lambda kv: (kv[1], kv[0]), default=None)
        out.append(
            CategoryShare(
                category=category,
                spend_cents=spend.get(category, 0),
                won_cents=won.get(category, 0),
                before_cents=before.get(category, Decimal(0)),
                after_cents=after.get(category, Decimal(0)),
                best_before=labels.get(top[0]) if top is not None and top[1] > 0 else None,
            )
        )
    out.sort(key=lambda c: (-c.spend_cents, c.category))
    return tuple(out)
