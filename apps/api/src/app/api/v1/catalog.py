from __future__ import annotations

from datetime import UTC, datetime

from fastapi import APIRouter

from app.content import disclaimers
from app.db.session import DbSession
from app.repositories.catalog import CatalogCardRow, CatalogRepository
from app.schemas.catalog import (
    CatalogCard,
    CatalogCardsResponse,
    CreditSummary,
    EarnSummary,
    ProgramSummary,
    RotatingSummary,
    SignupBonusSummary,
)

router = APIRouter(prefix="/catalog", tags=["catalog"])


@router.get("/cards", operation_id="listCatalogCards")
async def list_cards(session: DbSession) -> CatalogCardsResponse:
    """Verified cards with the terms in force today. Drafts are never returned."""
    today = datetime.now(UTC).date()
    rows = await CatalogRepository(session).verified_cards(today)
    return CatalogCardsResponse(
        as_of=today,
        cards=[_card(row) for row in rows],
        disclaimer=disclaimers.VERIFY_WITH_ISSUER,
    )


def _card(row: CatalogCardRow) -> CatalogCard:
    card, fee, bonus = row.card, row.fee, row.bonus
    return CatalogCard(
        slug=card.slug,
        name=card.name,
        issuer=row.issuer.name,
        network=row.network.name,
        program=ProgramSummary(
            slug=row.program.slug,
            name=row.program.name,
            kind=row.program.kind.value,
            default_cpp=_num(row.program.default_cpp),
        ),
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
            )
            for c in row.credits
        ],
        signup_bonus=(
            SignupBonusSummary(
                reward_points=bonus.reward_points,
                reward_cents=bonus.reward_cents,
                min_spend_cents=bonus.min_spend_cents,
                window_days=bonus.window_days,
                eligibility_notes=bonus.eligibility_notes,
            )
            if bonus
            else None
        ),
        rotating=(
            RotatingSummary(
                year=row.rotating.year,
                quarter=row.rotating.quarter,
                categories=row.rotating.categories,
                merchants=row.rotating.merchants,
                activation_start=row.rotating.activation_start,
                activation_deadline=row.rotating.activation_deadline,
            )
            if row.rotating
            else None
        ),
    )


def _num(value: object) -> str:
    """Decimal -> plain string without trailing zeros ('3.0000' -> '3', '1.50' -> '1.5')."""
    text = format(value, "f")
    return text.rstrip("0").rstrip(".") if "." in text else text
