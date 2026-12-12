from __future__ import annotations

from datetime import date
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.catalog import CategoryRef
from app.schemas.spending import MAX_AMOUNT_CENTS, CardRef, MerchantRef

Frequency = Literal["weekly", "biweekly", "monthly", "quarterly", "annually"]


class BillAdvice(BaseModel):
    """Set when the bill's card earns only its base rate and a better open card exists."""

    better_card: CardRef
    current_cents_per_dollar: str = Field(description="Value now, in cents per dollar.")
    better_cents_per_dollar: str
    yearly_gain_cents: int = Field(description="Extra value per year by switching.")
    reason: str


class RecurringOut(BaseModel):
    id: UUID
    merchant_text: str
    merchant: MerchantRef | None
    category: CategoryRef
    amount_cents: int
    frequency: Frequency
    first_charge_on: date
    next_charge_on: date
    active: bool
    card: CardRef | None = Field(description="None = unknown card.")
    advice: BillAdvice | None


class RecurringResponse(BaseModel):
    bills: list[RecurringOut]
    monthly_total_cents: int = Field(description="Active bills normalized to a month.")


class RecurringIn(BaseModel):
    merchant_slug: str | None = Field(default=None, max_length=150)
    merchant_text: str | None = Field(default=None, max_length=200)
    category_slug: str | None = Field(default=None, max_length=100)
    amount_cents: int = Field(gt=0, le=MAX_AMOUNT_CENTS)
    frequency: Frequency
    first_charge_on: date = Field(description="Charges up to today are logged right away.")
    user_card_id: UUID | None = None


class RecurringUpdate(BaseModel):
    merchant_slug: str | None = Field(default=None, max_length=150)
    merchant_text: str | None = Field(default=None, max_length=200)
    category_slug: str | None = Field(default=None, max_length=100)
    amount_cents: int | None = Field(default=None, gt=0, le=MAX_AMOUNT_CENTS)
    frequency: Frequency | None = None
    first_charge_on: date | None = None
    user_card_id: UUID | None = None
    active: bool | None = Field(default=None, description="False pauses the bill.")
