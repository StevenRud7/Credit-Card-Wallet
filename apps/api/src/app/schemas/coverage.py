"""Coverage: how your cards overlap, where they leave gaps, and which never win.

Values are whole cents (rounded half up from the engine's exact values); rates are
strings in cents per $1 (e.g. "4.5").
"""

from __future__ import annotations

from datetime import date
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.catalog import CategoryRef
from app.schemas.recommendations import ProgramRef
from app.schemas.wallet import MemberRef


class CoverageCard(BaseModel):
    """One of the member's open cards (a generic visual, never issuer art)."""

    id: UUID
    name: str
    card_slug: str
    issuer: str
    network: str
    color: str
    annual_fee_cents: int


class CardCategoryValue(BaseModel):
    """What one card earns in a category, per $1 spent."""

    user_card_id: UUID
    name: str
    program: ProgramRef
    cents_per_dollar: str = Field(description="Value per $1 in cents, e.g. '4.5'.")
    multiplier: str = Field(description="Points (or cents) per $1, e.g. '3'.")
    base_only: bool = Field(
        description="Only the card's everywhere (base) rate applies: a catch-all card."
    )
    reasons: list[str]


class CategoryCoverage(BaseModel):
    category: CategoryRef
    spend_cents: int = Field(description="Your spending here over the last 12 months.")
    cards: list[CardCategoryValue] = Field(description="Your open cards, best first.")
    leaders: list[UUID] = Field(
        description="The best card and every card within the overlap tolerance of it."
    )
    runner_up_id: UUID | None
    overlap: bool = Field(description="Two or more cards are (about) equally good here.")
    gap: bool = Field(description="No card earns anything, or the best is under the threshold.")
    gain_cents_per_dollar: str = Field(description="The best card's edge over the runner-up.")
    gain_cents: int = Field(description="That edge over your spending here.")


class RedundantCard(BaseModel):
    user_card_id: UUID
    name: str
    annual_fee_cents: int


class CoverageResponse(BaseModel):
    as_of: date
    period_start: date
    period_end: date
    member: MemberRef
    overlap_tolerance: str = Field(description="Cents per $1 within which cards overlap.")
    gap_threshold: str = Field(description="A best rate under this (cents per $1) is a gap.")
    cards: list[CoverageCard]
    categories: list[CategoryCoverage] = Field(description="Most spending first.")
    top: list[str] = Field(description="Category slugs with the most spending (up to 5).")
    overlaps: list[str] = Field(description="Category slugs where cards overlap.")
    gaps: list[str] = Field(description="Category slugs no card covers well.")
    redundant: list[RedundantCard] = Field(description="Cards that lead no category.")
    reasons: list[str]
    disclaimers: list[str]
