"""Per-card trackers: annual fee check, statement credits, sign-up bonus (brief 4.2, 11)."""

from __future__ import annotations

from datetime import date
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.spending import MAX_AMOUNT_CENTS, CardRef

Frequency = Literal["monthly", "quarterly", "semiannual", "annual", "every_n_years"]
ResetBasis = Literal["calendar", "cardmember_year"]


# ---- fee check ----


class FeeWindowOut(BaseModel):
    start: date
    end: date = Field(description="Inclusive.")
    rewards_cents: int = Field(description="Rewards actually earned on this card.")
    marginal_rewards_cents: int = Field(
        description="What this card added over your other cards (beyond next-best)."
    )
    credits_cents: int = Field(description="Credits you marked as used.")
    awards_cents: int = Field(description="Free nights and similar awards, valued in dollars.")
    fee_cents: int
    simple_net_cents: int = Field(description="rewards + credits + awards - fee.")
    net_cents: int = Field(description="Beyond next-best: marginal + credits + awards - fee.")


class DowngradeOut(BaseModel):
    slug: str = Field(description="Catalog card slug (links to the card page).")
    name: str
    color: str
    fee_cents: int
    marginal_rewards_cents: int
    benefits_cents: int = Field(description="Credits and awards at the usual usage percentage.")
    net_cents: int
    gain_cents: int = Field(description="Positive: better per year than keeping this card.")
    notes: str | None = Field(description="What the issuer says about this product change.")
    reasons: list[str]


class FeeCheckResponse(BaseModel):
    card: CardRef
    as_of: date = Field(description="Today in your time zone.")
    next_fee_date: date | None = Field(description="None: the card closes before then.")
    next_fee_cents: int
    earns_its_fee: bool = Field(description="Beyond next-best, over the last 12 months.")
    trailing_12_months: FeeWindowOut = Field(description="Uses the NEXT fee.")
    cardmember_year: FeeWindowOut = Field(description="Since your last anniversary.")
    downgrades: list[DowngradeOut] = Field(description="Best first.")
    reasons: list[str]


# ---- credits ----


class CreditPeriodOut(BaseModel):
    period_start: date
    period_end: date = Field(description="Exclusive: the next reset.")
    used_cents: int
    left_cents: int
    locked: bool


class CreditOut(BaseModel):
    key: str
    name: str
    amount_cents: int = Field(description="Per period.")
    frequency: Frequency
    every_n_years: int | None
    reset_basis: ResetBasis
    period_start: date
    next_reset: date = Field(description="The current period's exclusive end.")
    used_cents: int
    left_cents: int
    locked: bool = Field(description="Spend-unlocked and not unlocked yet this calendar year.")
    unlock_spend_cents: int | None
    year_spend_cents: int = Field(description="Net purchases on the card this calendar year.")
    reasons: list[str]
    history: list[CreditPeriodOut] = Field(description="Recent past periods, newest first.")


class CardCreditsResponse(BaseModel):
    card: CardRef
    as_of: date
    credits: list[CreditOut]


class CreditUsageIn(BaseModel):
    used_cents: int = Field(ge=0, le=MAX_AMOUNT_CENTS, description="Total used in the period.")
    period_start: date | None = Field(
        default=None, description="A period's first day; defaults to the current period."
    )


class CreditOverviewItem(BaseModel):
    card: CardRef
    key: str
    name: str
    amount_cents: int
    used_cents: int
    left_cents: int
    locked: bool
    period_start: date
    next_reset: date
    days_until_reset: int
    resets_soon: bool = Field(description="Money left and it resets within two weeks.")


class CreditsOverviewResponse(BaseModel):
    as_of: date
    items: list[CreditOverviewItem] = Field(description="Soonest reset first.")
    left_soon_cents: int = Field(description="Money left on credits that reset soon.")


# ---- sign-up bonus ----


class BonusOfferOut(BaseModel):
    min_spend_cents: int
    started_on: date
    deadline_on: date = Field(description="The last qualifying day.")
    reward_points: int | None
    reward_cents: int | None
    program: str | None = Field(description="Program name for points bonuses.")
    source: Literal["catalog", "yours"]
    match_multiplier: str | None = Field(
        default=None, description="First-year rewards match, e.g. '1' = dollar for dollar."
    )
    match_days: int | None = Field(default=None, description="The match period from opening.")


class BonusProgressOut(BaseModel):
    status: Literal["met", "on_track", "at_risk", "missed"]
    progress_cents: int = Field(description="Net purchases on the card in the window so far.")
    remaining_cents: int
    met_on: date | None
    days_left: int
    required_daily_cents: int
    required_monthly_cents: int
    average_daily_cents: int = Field(description="Your usual pace across all your cards.")
    average_monthly_cents: int
    average_window_days: int
    card_daily_cents: int = Field(description="Your pace on this card since the start.")
    projected_cents: int = Field(description="Progress by the deadline at your usual pace.")
    projected_met_on: date | None
    value_cents: int = Field(description="The bonus's value at your point values.")
    reasons: list[str]
    match_ends_on: date | None = Field(
        default=None, description="Rewards match: the last day of the match period."
    )
    match_earned_cents: int = Field(
        default=0, description="Rewards match: rewards earned on the card so far in the period."
    )
    match_cents: int = Field(default=0, description="Rewards match: the match earned so far.")


class SignupBonusResponse(BaseModel):
    card: CardRef
    as_of: date
    tracked: bool = Field(description="True once you started tracking this bonus.")
    received_on: date | None
    offer: BonusOfferOut | None = Field(description="None: no offer on record; enter yours.")
    catalog_offer: BonusOfferOut | None = Field(description="The public offer, if we have one.")
    progress: BonusProgressOut | None


class SignupBonusIn(BaseModel):
    """Start or update tracking. Leave a term out (null) to use the public offer's."""

    model_config = {"extra": "forbid"}

    started_on: date | None = Field(default=None, description="Defaults to the open date.")
    deadline_on: date | None = Field(default=None, description="The last qualifying day.")
    min_spend_cents: int | None = Field(default=None, ge=0, le=MAX_AMOUNT_CENTS)
    reward_points: int | None = Field(default=None, gt=0, le=10_000_000)
    reward_cents: int | None = Field(default=None, gt=0, le=MAX_AMOUNT_CENTS)
    received_on: date | None = Field(default=None, description="When the bonus was paid.")
