"""Recommendations: how a card would fit you, what-if wallets, and your points ecosystem."""

from __future__ import annotations

from collections.abc import Iterable
from decimal import Decimal
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query

from app.auth.dependencies import CurrentUserDep
from app.content import disclaimers
from app.db.session import DbSession
from app.domain import compare as cmp
from app.domain import fit as f
from app.domain.spending_basis import FULL_CONFIDENCE_DAYS, SpendingBasis
from app.domain.typical_spending import TYPICAL_SOURCE
from app.domain.valuation import effective_cpp
from app.errors import ProblemError
from app.schemas.catalog import CategoryRef, HouseholdSharing
from app.schemas.recommendations import (
    CandidateCard,
    CategoryGain,
    CategoryRate,
    CategoryShare,
    EcosystemCard,
    EcosystemLink,
    EcosystemOpportunity,
    EcosystemProgram,
    EcosystemResponse,
    FitRequest,
    FitResponse,
    FitResult,
    PoolingChange,
    ProgramRef,
    RateCard,
    RateOverlap,
    SpendingBasisOut,
    WalletTotals,
    WhatIfCard,
    WhatIfRequest,
    WhatIfResponse,
)
from app.schemas.reports import NamedRef
from app.schemas.wallet import MemberRef
from app.services.dashboard import cents
from app.services.lookup import humanize
from app.services.recommendations import (
    CatalogInfo,
    EcosystemReport,
    RecommendationError,
    RecommendationService,
    Setup,
)

router = APIRouter(prefix="/recommendations", tags=["recommendations"])

FALLBACK_COLOR = "#64748b"
DISCLAIMERS = [disclaimers.NOT_FINANCIAL_ADVICE, disclaimers.VERIFY_WITH_ISSUER]


def _pct(value: Decimal) -> str:
    """'50.00' -> '50', '1.250' -> '1.25'."""
    return format(value.normalize(), "f")


def _program(slug: str, setup: Setup) -> ProgramRef:
    program = setup.ctx.programs.get(slug)
    return ProgramRef(slug=slug, name=program.name if program else slug)


def _category(slug: str, setup: Setup) -> CategoryRef:
    return CategoryRef(slug=slug, name=setup.category_names.get(slug, slug))


def _candidate(info: CatalogInfo, setup: Setup) -> CandidateCard:
    return CandidateCard(
        slug=info.slug,
        name=info.name,
        issuer=info.issuer,
        network=info.network,
        color=info.color,
        program=_program(info.program_slug, setup),
        last_verified_on=info.last_verified_on,
    )


def _gains(changes: Iterable[f.CategoryChange], setup: Setup) -> list[CategoryGain]:
    return [
        CategoryGain(
            category=_category(c.category, setup),
            spend_cents=c.spend_cents,
            before_cents=cents(c.before_cents),
            after_cents=cents(c.after_cents),
            gain_cents=cents(c.gain_cents),
        )
        for c in changes
    ]


def _pooling(changes: Iterable[f.PoolingChange], setup: Setup) -> list[PoolingChange]:
    return [
        PoolingChange(
            user_card_id=p.user_card_id,
            card_name=p.card_name,
            from_program=_program(p.from_program, setup),
            to_program=_program(p.to_program, setup),
            extra_cents=cents(p.extra_cents),
        )
        for p in changes
    ]


def _totals(s: f.WalletSummary) -> WalletTotals:
    return WalletTotals(
        rewards_cents=cents(s.rewards_cents),
        fees_cents=s.fees_cents,
        benefits_cents=cents(s.benefits_cents),
        net_cents=cents(s.net_cents),
        net_with_benefits_cents=cents(s.net_with_benefits_cents),
    )


def _basis(setup: Setup) -> SpendingBasisOut:
    return spending_basis_out(setup.basis)


def spending_basis_out(b: SpendingBasis) -> SpendingBasisOut:
    """The spending basis for responses (also used by the planner)."""
    return SpendingBasisOut(
        source=b.source,
        logged_days=b.logged_days,
        logged_weight_pct=_pct((b.logged_weight * 100).quantize(Decimal("0.01"))),
        full_confidence_days=FULL_CONFIDENCE_DAYS,
        typical_source=TYPICAL_SOURCE if b.uses_typical else None,
    )


def _rate_card(r: cmp.Rate, setup: Setup) -> RateCard:
    return RateCard(
        user_card_id=r.user_card_id,
        name=r.card_name,
        program=_program(r.program, setup),
        cents_per_dollar=_pct(r.cents_per_dollar.quantize(Decimal("0.01"))),
        multiplier=_pct(r.multiplier.quantize(Decimal("0.01"))),
        kind=r.kind,
        reasons=[humanize(x, setup.ctx.names) for x in r.reasons],
    )


def _rates(
    comparison: cmp.RateComparison, gains: dict[str, Decimal], setup: Setup
) -> list[CategoryRate]:
    return [
        CategoryRate(
            category=_category(row.category, setup),
            spend_cents=row.spend_cents,
            candidate=_rate_card(row.candidate, setup),
            your_best=_rate_card(row.your_best, setup) if row.your_best is not None else None,
            edge_cents_per_dollar=_pct(row.edge_cents_per_dollar.quantize(Decimal("0.01"))),
            verdict=row.verdict,
            gain_cents=cents(gains.get(row.category, Decimal(0))),
        )
        for row in comparison.rows
    ]


def _member(setup: Setup) -> MemberRef:
    return MemberRef(id=setup.member.id, name=setup.member.name)


def _problem(exc: RecommendationError) -> ProblemError:
    return ProblemError(exc.status, exc.detail)


@router.post("/fit", operation_id="fitCards")
async def post_fit(user: CurrentUserDep, session: DbSession, body: FitRequest) -> FitResponse:
    """How each candidate card would fit your wallet: overlap, what it adds by category,
    net yearly value after the fee, and first-year extras, with plain-language reasons."""
    try:
        report = await RecommendationService(session, user.id).fit(
            body.card_slugs,
            profile=body.profile,
            usage_pct=body.usage_pct,
            member_id=body.member_id,
            blend=body.basis == "auto",
        )
    except RecommendationError as exc:
        raise _problem(exc) from exc
    setup = report.setup
    first = report.results[0].fit.what_if if report.results else None
    start, end = f.analysis_period(setup.today)
    return FitResponse(
        as_of=setup.today,
        period_start=start,
        period_end=end,
        member=_member(setup),
        spending_source=setup.basis.source,
        spending_basis=_basis(setup),
        spend_cents=first.after_simulation.purchases_cents if first else 0,
        usage_pct=_pct(body.usage_pct),
        results=[
            FitResult(
                card=_candidate(r.card, setup),
                overlap_pct=str(r.fit.overlap_pct),
                marginal_rewards_cents=cents(r.fit.marginal_rewards_cents),
                annual_fee_cents=r.fit.annual_fee_cents,
                steady_state_net_cents=cents(r.fit.steady_state_net_cents),
                benefits_cents=cents(r.fit.benefits_cents),
                signup_bonus_cents=cents(r.fit.signup_bonus_cents),
                signup_bonus_reachable=r.fit.signup_bonus_reachable,
                first_year_fee_cents=r.fit.first_year_fee_cents,
                first_year_extras_cents=cents(r.fit.first_year_extras_cents),
                first_year_net_cents=cents(r.fit.first_year_net_cents),
                categories=[
                    CategoryShare(
                        category=_category(c.category, setup),
                        spend_cents=c.spend_cents,
                        won_cents=c.won_cents,
                        before_cents=cents(c.before_cents),
                        after_cents=cents(c.after_cents),
                        gain_cents=cents(c.gain_cents),
                        best_before=c.best_before,
                    )
                    for c in r.categories
                ],
                new_programs=[_program(p, setup) for p in r.fit.new_programs],
                pooling_unlocks=_pooling(r.fit.pooling_unlocks, setup),
                reasons=[humanize(x, setup.ctx.names) for x in r.reasons],
                rates=_rates(r.rates, {c.category: c.gain_cents for c in r.categories}, setup),
                rate_overlap=RateOverlap(
                    better=r.rates.better,
                    same=r.rates.same,
                    worse=r.rates.worse,
                    overlap_pct=str(r.rates.overlap_pct),
                ),
                highlights=list(r.fit.highlights),
            )
            for r in report.results
        ],
        disclaimers=DISCLAIMERS,
    )


@router.post("/what-if", operation_id="whatIfWallet")
async def post_what_if(
    user: CurrentUserDep, session: DbSession, body: WhatIfRequest
) -> WhatIfResponse:
    """Your wallet before and after adding catalog cards and/or removing wallet cards:
    yearly rewards, fees, credits, net value and overlap."""
    try:
        report = await RecommendationService(session, user.id).what_if(
            body.add_card_slugs,
            body.remove_user_card_ids,
            profile=body.profile,
            usage_pct=body.usage_pct,
            member_id=body.member_id,
            blend=body.basis == "auto",
        )
    except RecommendationError as exc:
        raise _problem(exc) from exc
    setup, w = report.setup, report.result
    before_sim, after_sim = w.before_simulation, w.after_simulation
    removed = set(report.removed)
    added = {card_id: info for card_id, info in report.added}
    cards: list[WhatIfCard] = []
    for wc in setup.wallet:
        cards.append(
            WhatIfCard(
                id=wc.id,
                name=wc.label,
                status="removed" if wc.id in removed else "kept",
                slug=wc.card.slug,
                color=report.colors.get(wc.card.slug, FALLBACK_COLOR),
                before_cents=cents(before_sim.value_by_card.get(wc.id, Decimal(0))),
                after_cents=cents(after_sim.value_by_card.get(wc.id, Decimal(0))),
                spend_before_cents=before_sim.purchases_by_card.get(wc.id, 0),
                spend_after_cents=after_sim.purchases_by_card.get(wc.id, 0),
            )
        )
    for card_id, info in added.items():
        cards.append(
            WhatIfCard(
                id=card_id,
                name=info.name,
                status="added",
                slug=info.slug,
                color=info.color,
                before_cents=0,
                after_cents=cents(after_sim.value_by_card.get(card_id, Decimal(0))),
                spend_before_cents=0,
                spend_after_cents=after_sim.purchases_by_card.get(card_id, 0),
            )
        )
    before, after = _totals(w.before), _totals(w.after)
    return WhatIfResponse(
        as_of=setup.today,
        period_start=w.period_start,
        period_end=setup.today,
        member=_member(setup),
        spending_source=setup.basis.source,
        spending_basis=_basis(setup),
        spend_cents=after_sim.purchases_cents,
        usage_pct=_pct(body.usage_pct),
        before=before,
        after=after,
        delta=WalletTotals(
            rewards_cents=cents(w.rewards_delta_cents),
            fees_cents=w.fees_delta_cents,
            benefits_cents=cents(w.after.benefits_cents - w.before.benefits_cents),
            net_cents=cents(w.net_delta_cents),
            net_with_benefits_cents=cents(
                w.after.net_with_benefits_cents - w.before.net_with_benefits_cents
            ),
        ),
        overlap_pct=str(w.overlap_pct),
        cards=cards,
        new_categories=_gains(w.new_categories, setup),
        lost_categories=_gains(w.lost_categories, setup),
        new_programs=[_program(p, setup) for p in w.new_programs],
        lost_programs=[_program(p, setup) for p in w.lost_programs],
        pooling_changes=_pooling(w.pooling_changes, setup),
        reasons=list(report.reasons),
        disclaimers=DISCLAIMERS,
    )


def _eco_card(card_id: str, report: EcosystemReport) -> EcosystemCard:
    setup = report.setup
    label = next((w.label for w in (*setup.wallet, *setup.household) if w.id == card_id), card_id)
    return EcosystemCard(id=card_id, name=label, member=setup.member_names.get(card_id, ""))


def _eco_program(slug: str, report: EcosystemReport) -> ProgramRef:
    program = report.programs.get(slug)
    return ProgramRef(slug=slug, name=program.name if program else slug)


@router.get("/ecosystem", operation_id="getEcosystem")
async def get_ecosystem(
    user: CurrentUserDep,
    session: DbSession,
    member_id: Annotated[UUID | None, Query(description="Defaults to your primary member.")] = None,
) -> EcosystemResponse:
    """Your programs, the pooling in effect (including through household members' cards),
    and pooling you could unlock, valued on your last 12 months of spending."""
    try:
        report = await RecommendationService(session, user.id).ecosystem(member_id)
    except RecommendationError as exc:
        raise _problem(exc) from exc
    setup, e = report.setup, report.result
    start, end = f.analysis_period(setup.today)
    programs: list[EcosystemProgram] = []
    for holding in e.programs:
        row = report.programs.get(holding.program)
        programs.append(
            EcosystemProgram(
                program=ProgramRef(slug=holding.program, name=holding.name),
                kind=row.kind.value if row else "points",
                cpp=_pct(effective_cpp(holding.program, setup.ctx)),
                cards=[_eco_card(i, report) for i in holding.user_card_ids],
                household_sharing=(
                    HouseholdSharing.model_validate(row.household_sharing)
                    if row is not None and row.household_sharing
                    else None
                ),
            )
        )
    return EcosystemResponse(
        as_of=setup.today,
        period_start=start,
        period_end=end,
        member=_member(setup),
        rewards_cents=cents(e.rewards_cents),
        pooling_value_cents=cents(e.pooling_value_cents),
        programs=programs,
        links=[
            EcosystemLink(
                card=_eco_card(link.user_card_id, report),
                from_program=_eco_program(link.from_program, report),
                into_program=_eco_program(link.into_program, report),
                via=[_eco_card(i, report) for i in link.via_user_card_ids],
                household=link.household,
            )
            for link in e.links
        ],
        opportunities=[
            EcosystemOpportunity(
                card=_eco_card(o.user_card_id, report),
                from_program=_eco_program(o.from_program, report),
                into_program=_eco_program(o.into_program, report),
                needs_any=[NamedRef(slug=s, name=report.card_names.get(s, s)) for s in o.needs_any],
                household_ok=o.household_ok,
                extra_cents=cents(o.extra_cents),
            )
            for o in e.opportunities
        ],
        reasons=list(report.reasons),
        disclaimers=DISCLAIMERS,
    )
