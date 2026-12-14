"""Fit analysis, what-if and the ecosystem view (PROJECT_BRIEF.md 4.3, Section 11).

Values are whole cents (rounded half up from the engine's exact values); percentages and
rates are strings.
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.catalog import CategoryRef, HouseholdSharing
from app.schemas.reports import NamedRef
from app.schemas.wallet import MemberRef

SpendingSource = Literal["transactions", "profile"]

PROFILE_DESCRIPTION = (
    "Yearly spending by category slug, in cents. Leave out to use your last 12 months of "
    "transactions."
)


class SpendingInput(BaseModel):
    profile: dict[str, int] | None = Field(
        default=None, description=PROFILE_DESCRIPTION, max_length=100
    )
    usage_pct: Decimal = Field(
        default=Decimal(50),
        ge=0,
        le=100,
        description="How much of each card's credits you'd realistically use, in percent.",
    )
    member_id: UUID | None = Field(default=None, description="Defaults to your primary member.")


class FitRequest(SpendingInput):
    card_slugs: list[str] = Field(min_length=1, max_length=10, description="Catalog card slugs.")


class WhatIfRequest(SpendingInput):
    add_card_slugs: list[str] = Field(default_factory=list, max_length=10)
    remove_user_card_ids: list[UUID] = Field(
        default_factory=list, max_length=50, description="Wallet card ids to take out."
    )


class ProgramRef(BaseModel):
    slug: str
    name: str


class CandidateCard(BaseModel):
    slug: str
    name: str
    issuer: str
    network: str
    color: str
    program: ProgramRef
    last_verified_on: date | None


class CategoryShare(BaseModel):
    category: CategoryRef
    spend_cents: int = Field(description="Purchases in this category over the period.")
    won_cents: int = Field(description="Purchases where the candidate beats your best card.")
    before_cents: int
    after_cents: int
    gain_cents: int
    best_before: str | None = Field(description="Your card that earned the most here before.")


class CategoryGain(BaseModel):
    category: CategoryRef
    spend_cents: int
    before_cents: int
    after_cents: int
    gain_cents: int


class PoolingChange(BaseModel):
    user_card_id: str = Field(description="Wallet card id.")
    card_name: str
    from_program: ProgramRef
    to_program: ProgramRef
    extra_cents: int = Field(description="Extra yearly value of the card's points.")


class FitResult(BaseModel):
    card: CandidateCard
    overlap_pct: str = Field(
        description="Share of your spending where the card does NOT beat your best card."
    )
    marginal_rewards_cents: int = Field(description="Yearly rewards it adds (cap-aware).")
    annual_fee_cents: int
    steady_state_net_cents: int = Field(description="Rewards added minus the annual fee.")
    benefits_cents: int = Field(description="Credits and awards a year at usage_pct.")
    signup_bonus_cents: int
    signup_bonus_reachable: bool | None = Field(
        description="Your usual spending reaches the bonus minimum in time (null: no bonus)."
    )
    first_year_fee_cents: int
    first_year_extras_cents: int = Field(description="Sign-up bonus plus credits and awards.")
    first_year_net_cents: int
    categories: list[CategoryShare] = Field(description="Every spending category, largest first.")
    new_programs: list[ProgramRef]
    pooling_unlocks: list[PoolingChange]
    reasons: list[str]


class FitResponse(BaseModel):
    as_of: date
    period_start: date
    period_end: date
    member: MemberRef
    spending_source: SpendingSource
    spend_cents: int = Field(description="Purchases analyzed over the period.")
    usage_pct: str
    results: list[FitResult]
    disclaimers: list[str]


class WalletTotals(BaseModel):
    rewards_cents: int
    fees_cents: int
    benefits_cents: int
    net_cents: int = Field(description="Rewards minus fees.")
    net_with_benefits_cents: int


class WhatIfCard(BaseModel):
    id: str = Field(description="Wallet card id, or a temporary id for an added card.")
    name: str
    status: Literal["kept", "added", "removed"]
    slug: str
    color: str
    before_cents: int
    after_cents: int
    spend_before_cents: int = Field(description="Purchases it wins before.")
    spend_after_cents: int


class WhatIfResponse(BaseModel):
    as_of: date
    period_start: date
    period_end: date
    member: MemberRef
    spending_source: SpendingSource
    spend_cents: int
    usage_pct: str
    before: WalletTotals
    after: WalletTotals
    delta: WalletTotals
    overlap_pct: str = Field(description="Share of spending the added cards don't win.")
    cards: list[WhatIfCard]
    new_categories: list[CategoryGain]
    lost_categories: list[CategoryGain]
    new_programs: list[ProgramRef]
    lost_programs: list[ProgramRef]
    pooling_changes: list[PoolingChange]
    reasons: list[str]
    disclaimers: list[str]


class EcosystemCard(BaseModel):
    id: str
    name: str
    member: str


class EcosystemProgram(BaseModel):
    program: ProgramRef
    kind: Literal["cash", "points", "miles"]
    cpp: str = Field(description="Your value of one point, in cents.")
    cards: list[EcosystemCard]
    household_sharing: HouseholdSharing | None = Field(description="Null: not researched yet.")


class EcosystemLink(BaseModel):
    card: EcosystemCard
    from_program: ProgramRef
    into_program: ProgramRef
    via: list[EcosystemCard]
    household: bool = Field(description="Works only thanks to another member's card.")


class EcosystemOpportunity(BaseModel):
    card: EcosystemCard
    from_program: ProgramRef
    into_program: ProgramRef
    needs_any: list[NamedRef] = Field(description="Catalog cards; any one works.")
    household_ok: bool = Field(description="Another household member's card would also work.")
    extra_cents: int = Field(description="Extra yearly value of pooling alone.")


class EcosystemResponse(BaseModel):
    as_of: date
    period_start: date
    period_end: date
    member: MemberRef
    rewards_cents: int
    pooling_value_cents: int
    programs: list[EcosystemProgram]
    links: list[EcosystemLink]
    opportunities: list[EcosystemOpportunity]
    reasons: list[str]
    disclaimers: list[str]
