from __future__ import annotations

from datetime import date
from typing import Literal

from pydantic import BaseModel, Field


class CardQuery(BaseModel):
    """Filters for GET /catalog/cards (query parameters)."""

    model_config = {"extra": "forbid"}

    issuer: str | None = Field(default=None, max_length=100, description="Issuer slug")
    network: str | None = Field(default=None, max_length=100, description="Network slug")
    status: Literal["available", "closed_to_new_applicants", "discontinued"] | None = None
    card_kind: Literal["personal", "business"] = "personal"
    min_fee_cents: int | None = Field(default=None, ge=0)
    max_fee_cents: int | None = Field(default=None, ge=0)
    q: str | None = Field(default=None, max_length=100, description="Card or issuer name contains")


class ProgramSummary(BaseModel):
    slug: str
    name: str
    kind: Literal["cash", "points", "miles"]
    default_cpp: str = Field(description="Default value of one point/mile in cents, e.g. '2.0'.")


class EarnSummary(BaseModel):
    multiplier: str = Field(description="Points per dollar (or percent back), e.g. '3'.")
    match_type: Literal["base", "category", "merchant", "portal", "rotating", "choice"]
    category: str | None
    merchant: str | None
    cap_cents: int | None = Field(description="Spend cap for this rate, if any.")
    cap_period: Literal["month", "quarter", "calendar_year", "cardmember_year"] | None
    rate_after_cap: str | None
    requires_activation: bool
    notes: str | None


class CreditSummary(BaseModel):
    name: str
    amount_cents: int
    frequency: Literal["monthly", "quarterly", "semiannual", "annual", "every_n_years"]
    every_n_years: int | None
    enrollment_required: bool
    unlock_spend_cents: int | None = Field(
        description="Earned only after this much spend on the card in a calendar year."
    )


class SignupBonusSummary(BaseModel):
    reward_points: int | None
    reward_cents: int | None
    min_spend_cents: int
    window_days: int
    eligibility_notes: str | None


class RotatingSummary(BaseModel):
    year: int
    quarter: int = Field(ge=1, le=4)
    categories: list[str] = Field(description="Category names for this quarter.")
    merchants: list[str] = Field(description="Individual merchants for this quarter.")
    activation_start: date | None
    activation_deadline: date | None


class CatalogCard(BaseModel):
    slug: str
    name: str
    issuer: str
    issuer_slug: str
    network: str
    network_slug: str
    program: ProgramSummary
    color: str = Field(description="Hex color for the generic card visual (never issuer art).")
    status: Literal["available", "closed_to_new_applicants", "discontinued"]
    public_url: str | None
    last_verified_on: date
    annual_fee_cents: int | None
    first_year_fee_cents: int | None
    fx_fee_bps: int | None
    earn: list[EarnSummary]
    credits: list[CreditSummary]
    signup_bonus: SignupBonusSummary | None
    rotating: RotatingSummary | None = Field(
        description="This quarter's rotating bonus categories, for cards that have them."
    )


class PoolingSummary(BaseModel):
    pools_into: ProgramSummary
    requires_any: list[str] = Field(description="Card names; holding any one unlocks pooling.")


class SourceSummary(BaseModel):
    url: str
    kind: Literal[
        "issuer_page", "upstream_dataset", "press_release", "user_report", "reference_page"
    ]


class ChoiceSummary(BaseModel):
    categories: list[str] = Field(description="Category names you can choose from.")
    change_frequency: Literal["monthly", "quarterly", "anytime", "annually", "automatic"] = Field(
        description="'automatic': the card's top eligible category each billing cycle."
    )


class CatalogCardDetail(CatalogCard):
    upcoming_rotating: list[RotatingSummary] = Field(
        description="Announced rotating categories for later quarters."
    )
    exclusions: list[str] = Field(description="Categories/merchants that never earn bonus rates.")
    pooling: list[PoolingSummary]
    choice_options: list[ChoiceSummary]
    sources: list[SourceSummary] = Field(description="Pages the card was verified against.")
    verified_by: str | None


class CatalogCardsResponse(BaseModel):
    as_of: date = Field(description="Terms shown are the ones in force on this date.")
    cards: list[CatalogCard]
    disclaimer: str


class CatalogCardResponse(BaseModel):
    as_of: date
    card: CatalogCardDetail
    disclaimer: str


class ProgramInfo(ProgramSummary):
    issuer: str | None
    is_transferable: bool
    cpp_source: str | None
    cpp_updated_on: date | None


class CategoryInfo(BaseModel):
    slug: str
    name: str
    parent: str | None = Field(description="Parent category slug; a parent's rules cover it.")
    description: str | None


class MerchantInfo(BaseModel):
    slug: str
    name: str
    aliases: list[str]
    default_category: CategoryRef
    confidence: Literal["high", "medium", "low"]


class CategoryRef(BaseModel):
    slug: str
    name: str
