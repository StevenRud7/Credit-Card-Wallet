from __future__ import annotations

from datetime import date
from typing import Literal

from pydantic import BaseModel, Field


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
    network: str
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


class CatalogCardsResponse(BaseModel):
    as_of: date = Field(description="Terms shown are the ones in force on this date.")
    cards: list[CatalogCard]
    disclaimer: str
