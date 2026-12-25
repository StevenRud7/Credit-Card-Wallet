from __future__ import annotations

from datetime import UTC, date, datetime
from decimal import ROUND_HALF_UP, Decimal
from typing import Annotated

from fastapi import APIRouter, Query

from app.content import disclaimers
from app.db.session import DbSession
from app.errors import ProblemError
from app.models import RewardProgram
from app.models.enums import CardKind, CardStatus, DataStatus
from app.repositories.catalog import (
    CardFilters,
    CatalogCardRow,
    CatalogRepository,
    RotatingRow,
    quarter_of,
)
from app.schemas.catalog import (
    CardQuery,
    CatalogCard,
    CatalogCardDetail,
    CatalogCardResponse,
    CatalogCardsResponse,
    CategoryInfo,
    CategoryRef,
    ChoiceSummary,
    CreditSummary,
    EarnSummary,
    HouseholdSharing,
    IssuerRuleSummary,
    MerchantInfo,
    PointAwardSummary,
    PoolingSummary,
    ProductChangeCard,
    ProductChangeSummary,
    ProgramInfo,
    ProgramSharing,
    ProgramSummary,
    RotatingSummary,
    SignupBonusSummary,
    SourceSummary,
    TransferPartnerSummary,
)
from app.schemas.reports import MerchantCoding, MerchantDetail, NamedRef
from app.services.merchant_codings import merchant_belief

router = APIRouter(prefix="/catalog", tags=["catalog"])


def _today() -> date:
    return datetime.now(UTC).date()


@router.get("/cards", operation_id="listCatalogCards")
async def list_cards(
    session: DbSession, params: Annotated[CardQuery, Query()]
) -> CatalogCardsResponse:
    """Verified cards with the terms in force today. Drafts are never returned."""
    today = _today()
    filters = CardFilters(
        issuer=params.issuer,
        network=params.network,
        status=CardStatus(params.status) if params.status else None,
        card_kind=CardKind(params.card_kind),
        min_fee_cents=params.min_fee_cents,
        max_fee_cents=params.max_fee_cents,
        query=params.q,
        sort=params.sort,
    )
    rows = await CatalogRepository(session).verified_cards(today, filters)
    return CatalogCardsResponse(
        as_of=today,
        cards=[_card(row, today) for row in rows],
        disclaimer=disclaimers.VERIFY_WITH_ISSUER,
    )


@router.get("/cards/{slug}", operation_id="getCatalogCard")
async def get_card(slug: str, session: DbSession) -> CatalogCardResponse:
    """One verified card: full terms, exclusions, pooling, rotating calendar, sources,
    transfer partners, issuer rules, product changes, point awards and points sharing."""
    today = _today()
    row = await CatalogRepository(session).card_detail(slug, today)
    if row is None:
        raise ProblemError(404, "No verified card with that name.")
    later = [r for r in row.rotating if (r.year, r.quarter) > quarter_of(today)]
    detail = CatalogCardDetail(
        **_card(row, today).model_dump(),
        upcoming_rotating=[_rotating(r) for r in later],
        exclusions=row.exclusions,
        pooling=[
            PoolingSummary(
                pools_into=_program(p.program), requires_any=p.requires_any, household=p.household
            )
            for p in row.pooling
        ],
        choice_options=[
            ChoiceSummary.model_validate(c, from_attributes=True) for c in row.choice_options
        ],
        sources=[SourceSummary.model_validate(s, from_attributes=True) for s in row.sources],
        transfer_partners=[
            TransferPartnerSummary(
                from_program=_program(t.from_program),
                to_program=_program(t.to_program),
                ratio_from=t.partner.ratio_from,
                ratio_to=t.partner.ratio_to,
                requires_any=t.requires_any,
                applies_to_this_card=t.applies,
                notes=t.partner.notes,
                sources=list(t.partner.sources or []),
            )
            for t in row.transfers
        ],
        issuer_rules=[
            IssuerRuleSummary(
                slug=r.rule.slug,
                name=r.rule.name,
                rule_type=r.rule.rule_type.value,
                explanation=r.rule.explanation,
                confidence=r.rule.confidence.value,
                verified=r.rule.data_status is DataStatus.VERIFIED,
                last_reviewed_on=r.rule.last_reviewed_on,
                sources=r.sources,
            )
            for r in row.issuer_rules
        ],
        product_changes=[
            ProductChangeSummary(
                direction="to" if p.direction == "to" else "from",
                card=ProductChangeCard(
                    slug=p.card.slug,
                    name=p.card.name,
                    in_catalog=p.card.data_status is DataStatus.VERIFIED,
                ),
                kind=p.path.kind.value if p.path.kind else None,
                confidence=p.path.confidence.value if p.path.confidence else None,
                notes=p.path.notes,
                sources=list(p.path.sources or []),
            )
            for p in row.product_changes
        ],
        point_awards=[
            PointAwardSummary(
                name=a.award.name,
                points=a.award.points,
                program=_program(a.program),
                frequency=a.award.frequency.value,
                every_n_years=a.award.every_n_years,
                unlock_spend_cents=a.award.unlock_spend_cents,
                estimated_cents=int(
                    (Decimal(a.award.points) * a.program.default_cpp).quantize(
                        Decimal(1), rounding=ROUND_HALF_UP
                    )
                ),
                notes=a.award.notes,
            )
            for a in row.awards
        ],
        household_sharing=[
            ProgramSharing(
                program=_program(program),
                sharing=HouseholdSharing.model_validate(program.household_sharing)
                if program.household_sharing
                else None,
            )
            for program in [row.program, *(p.program for p in row.pooling)]
        ],
    )
    return CatalogCardResponse(as_of=today, card=detail, disclaimer=disclaimers.VERIFY_WITH_ISSUER)


@router.get("/programs", operation_id="listPrograms")
async def list_programs(session: DbSession) -> list[ProgramInfo]:
    """Reward programs with their default point values and where those come from."""
    return [
        ProgramInfo(
            **_program(program).model_dump(),
            issuer=issuer,
            is_transferable=program.is_transferable,
            cpp_source=program.cpp_source,
            cpp_updated_on=program.cpp_updated_on,
        )
        for program, issuer in await CatalogRepository(session).programs()
    ]


@router.get("/categories", operation_id="listCategories")
async def list_categories(session: DbSession) -> list[CategoryInfo]:
    return [
        CategoryInfo(
            slug=c.slug,
            name=c.name,
            parent=parent,
            description=c.description,
            apple_pay_accepted=c.apple_pay_accepted,
        )
        for c, parent in await CatalogRepository(session).categories()
    ]


@router.get("/merchants", operation_id="searchMerchants")
async def search_merchants(
    session: DbSession,
    query: Annotated[str, Query(min_length=1, max_length=100)],
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
) -> list[MerchantInfo]:
    """Merchant autocomplete: name-prefix matches first, then alias matches."""
    return [
        MerchantInfo(
            slug=m.slug,
            name=m.name,
            aliases=list(m.aliases or []),
            default_category=CategoryRef(slug=c.slug, name=c.name),
            confidence=m.confidence.value,
        )
        for m, c in await CatalogRepository(session).merchants(query, limit)
    ]


MERCHANT_CODING_NOTE = (
    "Merchant coding is set by the merchant and the card network, and can change. "
    "Check your statement to see how a purchase actually coded."
)


@router.get("/merchants/{slug}", operation_id="getMerchant")
async def get_merchant(slug: str, session: DbSession) -> MerchantDetail:
    """How a merchant is believed to code, where that comes from, and confirmed per-card
    (or per-network) codings from moderated user reports."""
    belief = await merchant_belief(session, slug)
    if belief is None:
        raise ProblemError(404, "No merchant with that name.")
    merchant, default = belief.merchant, belief.default_category
    return MerchantDetail(
        slug=merchant.slug,
        name=merchant.name,
        aliases=list(merchant.aliases or []),
        default_category=CategoryRef(slug=default.slug, name=default.name),
        confidence=merchant.confidence.value,
        source=merchant.source,
        codings=[
            MerchantCoding(
                card=NamedRef(slug=c.card.slug, name=c.card.name) if c.card else None,
                network=NamedRef(slug=c.network.slug, name=c.network.name) if c.network else None,
                category=CategoryRef(slug=c.category.slug, name=c.category.name),
                report_count=c.coding.report_count,
                confirmed_on=c.confirmed_on,
            )
            for c in belief.codings
        ],
        disclaimer=MERCHANT_CODING_NOTE,
    )


def _program(program: RewardProgram) -> ProgramSummary:
    return ProgramSummary(
        slug=program.slug,
        name=program.name,
        kind=program.kind.value,
        default_cpp=_num(program.default_cpp),
    )


def _rotating(r: RotatingRow) -> RotatingSummary:
    return RotatingSummary(
        year=r.year,
        quarter=r.quarter,
        categories=r.categories,
        merchants=r.merchants,
        activation_start=r.activation_start,
        activation_deadline=r.activation_deadline,
    )


def _card(row: CatalogCardRow, today: date) -> CatalogCard:
    card, fee, bonus = row.card, row.fee, row.bonus
    current = next((r for r in row.rotating if (r.year, r.quarter) == quarter_of(today)), None)
    return CatalogCard(
        slug=card.slug,
        name=card.name,
        issuer=row.issuer.name,
        issuer_slug=row.issuer.slug,
        network=row.network.name,
        network_slug=row.network.slug,
        program=_program(row.program),
        color=card.color,
        status=card.status.value,
        public_url=card.public_url,
        # Never NULL for verified cards (DB check constraint verified_has_date).
        last_verified_on=card.last_verified_on or row.card.updated_at.date(),
        annual_fee_cents=fee.annual_fee_cents if fee else None,
        first_year_fee_cents=fee.first_year_fee_cents if fee else None,
        fx_fee_bps=fee.fx_fee_bps if fee else None,
        earn=[
            EarnSummary(
                multiplier=_num(e.rule.multiplier),
                match_type=e.rule.match_type.value,
                category=e.category,
                merchant=e.merchant,
                cap_cents=e.cap.cap_amount_cents if e.cap else None,
                cap_period=e.cap.period.value if e.cap else None,
                rate_after_cap=_num(e.cap.rate_after_cap) if e.cap else None,
                requires_activation=e.rule.requires_activation,
                apple_pay_only=e.rule.apple_pay_only,
                notes=e.rule.notes,
            )
            for e in row.earn
        ],
        credits=[
            CreditSummary(
                name=c.name,
                amount_cents=c.amount_cents,
                frequency=c.frequency.value,
                every_n_years=c.every_n_years,
                enrollment_required=c.enrollment_required,
                unlock_spend_cents=c.unlock_spend_cents,
            )
            for c in row.credits
        ],
        signup_bonus=(
            SignupBonusSummary(
                reward_points=bonus.reward_points,
                reward_cents=bonus.reward_cents,
                min_spend_cents=bonus.min_spend_cents,
                window_days=bonus.window_days,
                match_multiplier=_num(bonus.match_multiplier)
                if bonus.match_multiplier is not None
                else None,
                match_days=bonus.match_days,
                eligibility_notes=bonus.eligibility_notes,
            )
            if bonus
            else None
        ),
        rotating=_rotating(current) if current else None,
    )


def _num(value: object) -> str:
    """Decimal -> plain string without trailing zeros ('3.0000' -> '3', '1.50' -> '1.5')."""
    text = format(value, "f")
    return text.rstrip("0").rstrip(".") if "." in text else text
