from __future__ import annotations

from datetime import date
from typing import Literal

from pydantic import BaseModel, Field

# Every cap period the engine knows (lifetime = a promo's total limit, e.g. "up to $5,000").
CapPeriodName = Literal["month", "quarter", "calendar_year", "cardmember_year", "lifetime"]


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
    sort: Literal["issuer", "name", "fee_asc", "fee_desc"] = Field(
        default="issuer", description="Order: issuer then name (default), name, or annual fee."
    )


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
    cap_period: CapPeriodName | None
    rate_after_cap: str | None
    requires_activation: bool
    apple_pay_only: bool = Field(description="Only when paying with Apple Pay.")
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
    match_multiplier: str | None = Field(
        description="First-year rewards match, e.g. '1' = every reward matched dollar for dollar."
    )
    match_days: int | None = Field(description="The match period from opening, in days.")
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
    household: bool = Field(
        default=False,
        description="A household member's qualifying card also unlocks it (the issuer lets "
        "points move to one household member).",
    )


class HouseholdSharing(BaseModel):
    """Who a program's points can be moved to, besides your own accounts."""

    allowed: bool
    scope: Literal["none", "authorized_users", "household", "anyone"]
    fee_free: bool
    fee: str | None = None
    max_recipients: int | None = None
    annual_limit_points: int | None = None
    conditions: str | None = None
    notes: str | None = None
    effective_from: date | None = None
    confidence: Literal["official", "widely_reported", "anecdotal"]
    sources: list[str]
    last_reviewed_on: date | None = None


class ProgramSharing(BaseModel):
    program: ProgramSummary
    sharing: HouseholdSharing | None = Field(description="Null: not researched yet.")


class TransferPartnerSummary(BaseModel):
    from_program: ProgramSummary
    to_program: ProgramSummary
    ratio_from: int = Field(description="Points you transfer.")
    ratio_to: int = Field(description="Partner points you get for them.")
    requires_any: list[str] = Field(
        description="Card names; this ratio needs one of them. Empty: any card in the program."
    )
    applies_to_this_card: bool
    notes: str | None
    sources: list[str]


class IssuerRuleSummary(BaseModel):
    slug: str
    name: str
    rule_type: str
    explanation: str
    confidence: Literal["official", "widely_reported", "anecdotal"] = Field(
        description="official: on the issuer's pages; widely_reported: reviewers agree; "
        "anecdotal: one source or sources disagree."
    )
    verified: bool = Field(description="False: still being confirmed.")
    last_reviewed_on: date | None
    sources: list[str]


class ProductChangeCard(BaseModel):
    slug: str
    name: str
    in_catalog: bool = Field(description="Verified, so it has its own page.")


class ProductChangeSummary(BaseModel):
    direction: Literal["to", "from"] = Field(
        description="'to': this card can change into `card`; 'from': `card` can change into it."
    )
    card: ProductChangeCard
    kind: Literal["downgrade", "upgrade", "lateral"] | None
    confidence: Literal["official", "widely_reported", "anecdotal"] | None
    notes: str | None
    sources: list[str]


class PointAwardSummary(BaseModel):
    name: str
    points: int
    program: ProgramSummary
    frequency: Literal["monthly", "quarterly", "semiannual", "annual", "every_n_years"]
    every_n_years: int | None
    unlock_spend_cents: int | None = Field(
        description="Earned only after this much spend on the card in the period."
    )
    estimated_cents: int = Field(description="Points x the program's default value.")
    notes: str | None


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
    transfer_partners: list[TransferPartnerSummary] = Field(
        description="Partners of the card's program and of programs it can pool into."
    )
    issuer_rules: list[IssuerRuleSummary] = Field(description="Issuer rules for applying.")
    product_changes: list[ProductChangeSummary]
    point_awards: list[PointAwardSummary]
    household_sharing: list[ProgramSharing] = Field(
        description="Points sharing for the card's program and the programs it can pool into."
    )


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
    apple_pay_accepted: bool = Field(
        description="False for bills (bank transfer, autopay): Apple Pay-only rates never apply."
    )


class MerchantInfo(BaseModel):
    slug: str
    name: str
    aliases: list[str]
    default_category: CategoryRef
    confidence: Literal["high", "medium", "low"]


class CategoryRef(BaseModel):
    slug: str
    name: str
