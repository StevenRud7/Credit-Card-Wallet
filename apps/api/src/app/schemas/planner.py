from __future__ import annotations

from datetime import date
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.recommendations import SpendingBasisOut
from app.schemas.wallet import MemberRef

ScoreRangeName = Literal["<580", "580-669", "670-739", "740-799", "800+", "unknown"]
LoanTypeName = Literal["mortgage", "auto", "other"]
ResultName = Literal["approved", "denied", "pending"]
RuleStatus = Literal["allowed", "bonus_ineligible", "blocked"]
MonthStatusName = Literal["pick", "no_pick", "spacing", "yearly_limit", "loan_pause"]


class PlannerProfile(BaseModel):
    member: MemberRef
    score_range: ScoreRangeName = Field(description="A range only, never an exact score.")
    loan_type: LoanTypeName | None
    loan_date: date | None
    pause_months: int = Field(description="New cards pause this many months before the loan.")
    max_new_per_year: int
    spacing_days: int = Field(description="Minimum days between applications.")
    saved: bool = Field(description="False: the defaults, nothing saved yet.")


class PlannerProfileIn(BaseModel):
    score_range: ScoreRangeName = "unknown"
    loan_type: LoanTypeName | None = None
    loan_date: date | None = None
    pause_months: int = Field(default=6, ge=0, le=24)
    max_new_per_year: int = Field(default=4, ge=0, le=24)
    spacing_days: int = Field(default=90, ge=0, le=365)


class CardSummary(BaseModel):
    slug: str
    name: str
    issuer: str
    color: str
    annual_fee_cents: int | None
    last_verified_on: date | None


class ApplicationOut(BaseModel):
    id: UUID
    member: MemberRef
    card: CardSummary | None = Field(description="None for a card that isn't in our catalog.")
    card_text: str | None
    issuer: str | None
    applied_on: date
    result: ResultName
    bonus_received_on: date | None


class ApplicationsResponse(BaseModel):
    applications: list[ApplicationOut]


class ApplicationIn(BaseModel):
    member_id: UUID | None = Field(default=None, description="Defaults to your primary member.")
    card_slug: str | None = Field(default=None, max_length=150)
    card_text: str | None = Field(
        default=None, max_length=200, description="A card that isn't in our catalog."
    )
    issuer_slug: str | None = Field(default=None, max_length=100)
    applied_on: date
    result: ResultName = "approved"
    bonus_received_on: date | None = None


class RuleHitOut(BaseModel):
    rule_slug: str
    rule_name: str
    effect: Literal["no_approval", "no_bonus"]
    clears_on: date | None = Field(description="None: no end date (close a card, or never).")
    detail: str


class PickOut(BaseModel):
    card: CardSummary
    apply_on: date
    value_cents: int = Field(description="First-year value after fees, whole cents.")
    marginal_rewards_cents: int = Field(description="Extra rewards a year.")
    annual_fee_cents: int
    first_year_fee_cents: int
    benefits_cents: int
    bonus_cents: int = Field(description="The sign-up bonus counted (0 if not reachable).")
    bonus_reachable: bool | None
    why: list[str]
    cautions: list[str]


class CandidateMonthOut(BaseModel):
    slug: str
    status: RuleStatus
    clears_on: date | None
    rules: list[str]


class MonthOut(BaseModel):
    month: date = Field(description="First day of the month.")
    status: MonthStatusName
    opens_on: date = Field(description="Earliest date the plan limits allow an application.")
    pick: PickOut | None
    notes: list[str]
    candidates: list[CandidateMonthOut]


class CandidateOut(BaseModel):
    card: CardSummary
    status: RuleStatus = Field(description="Issuer rules today.")
    clears_on: date | None
    bonus_clears_on: date | None
    value_cents: int
    bonus_reachable: bool | None
    planned_on: date | None
    why_not_now: list[str]
    cautions: list[str]
    blocks: list[RuleHitOut]
    bonus_blocks: list[RuleHitOut]


class PlanResponse(BaseModel):
    member: MemberRef
    as_of: date
    months: list[MonthOut]
    candidates: list[CandidateOut] = Field(description="Most valuable first.")
    pause_starts_on: date | None
    pause_ends_on: date | None
    yearly_spend_cents: int
    spending_basis: SpendingBasisOut = Field(
        description="Which spending values are based on (typical spending while little is logged)."
    )
    new_cards_24: int = Field(description="Personal cards opened in the last 24 months.")
    profile: PlannerProfile
    notes: list[str]
    disclaimers: list[str]
