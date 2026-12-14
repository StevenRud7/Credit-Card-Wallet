from __future__ import annotations

from datetime import date
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.catalog import CategoryRef
from app.schemas.spending import MAX_AMOUNT_CENTS, CardRef, MerchantRef


class RewardsRange(BaseModel):
    """Query parameters: a date range (defaults to this month and the five before it)."""

    model_config = {"extra": "forbid"}

    date_from: date | None = Field(default=None, alias="from")
    date_to: date | None = Field(default=None, alias="to")


class SummaryQuery(RewardsRange):
    group_by: Literal["month", "category", "card"] = "month"


class MissedQuery(RewardsRange):
    limit: int = Field(default=20, ge=1, le=100)


class RewardFigures(BaseModel):
    spend_cents: int = Field(description="Net spend: purchases minus refunds.")
    earned_cents: int = Field(description="Value earned on the cards you used.")
    optimal_cents: int = Field(description="Best your wallet could have earned.")
    missed_cents: int = Field(description="optimal - earned.")
    transaction_count: int


class RewardGroup(RewardFigures):
    key: str = Field(description="'2026-11' (month), a category slug, or a wallet card id.")
    label: str
    color: str | None = Field(description="Card color (group_by=card).")


class RewardsSummaryResponse(BaseModel):
    date_from: date
    date_to: date
    group_by: Literal["month", "category", "card"]
    totals: RewardFigures
    unknown_card_count: int = Field(
        description="Transactions with no card recorded (they earn 0, so all of it is missed)."
    )
    groups: list[RewardGroup] = Field(
        description="Months in order (every month in the range); categories and cards by size."
    )
    unused_credits_cents: int = Field(
        description="Statement credits left unused in periods that ended in the range. Also "
        "missed value, but kept apart from the rewards figures above."
    )


class MissedItem(BaseModel):
    transaction_id: UUID
    occurred_on: date
    merchant: str
    category: CategoryRef
    amount_cents: int
    card: CardRef | None = Field(description="The card you used (None = not recorded).")
    best_card: CardRef | None
    earned_cents: int
    optimal_cents: int
    missed_cents: int
    reasons: list[str] = Field(description="Why the better card earns more.")
    used_card_notes: list[str] = Field(
        description="Notes on the card you used (e.g. a quarter you didn't activate)."
    )


class MissedResponse(BaseModel):
    date_from: date
    date_to: date
    total_missed_cents: int
    missed_count: int = Field(description="All purchases with missed value (items is the top).")
    items: list[MissedItem]


class BestCardQuery(BaseModel):
    model_config = {"extra": "forbid"}

    merchant: str | None = Field(default=None, max_length=150, description="Merchant slug.")
    category: str | None = Field(
        default=None, max_length=100, description="Category slug (defaults to the merchant's)."
    )
    amount_cents: int = Field(default=10000, gt=0, le=MAX_AMOUNT_CENTS)
    portal: bool = Field(default=False, description="Booked through the card's travel portal.")


class BestCardRanking(BaseModel):
    card: CardRef
    program: str = Field(description="Where the points land (after pooling).")
    value_cents: int = Field(description="Value of the purchase's rewards, in whole cents.")
    cents_per_dollar: str = Field(description='e.g. "5.0" = 5 cents per dollar (5%).')
    effective_multiplier: str
    reasons: list[str]


class BestCardResponse(BaseModel):
    on: date = Field(description="Today in your time zone; caps used so far count.")
    amount_cents: int
    portal: bool
    merchant: MerchantRef | None
    category: CategoryRef
    rankings: list[BestCardRanking] = Field(description="Cards open today, best first.")
    notes: list[str]
