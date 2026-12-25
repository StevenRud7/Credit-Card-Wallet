from __future__ import annotations

from datetime import date
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.catalog import CategoryRef

Kind = Literal["purchase", "refund"]
# Up to $1,000,000.00 per transaction.
MAX_AMOUNT_CENTS = 100_000_000


class MerchantRef(BaseModel):
    slug: str
    name: str


class CardRef(BaseModel):
    id: UUID = Field(description="Wallet card id")
    name: str
    nickname: str | None
    color: str


class TransactionOut(BaseModel):
    id: UUID
    occurred_on: date
    kind: Kind
    amount_cents: int = Field(description="Always positive; `kind` says purchase or refund.")
    merchant_text: str
    merchant: MerchantRef | None
    category: CategoryRef
    category_source: Literal["merchant", "user", "import_rule"]
    card: CardRef | None = Field(description="None = unknown card.")
    source: Literal["manual", "recurring", "csv", "receipt", "quick_add"]
    via_portal: bool = Field(description="Booked through the card issuer's travel portal.")
    paid_with_apple_pay: bool | None = Field(
        description="Paid with Apple Pay (Apple Pay-only rates apply); None = the card's setting."
    )
    note: str | None


class TransactionsResponse(BaseModel):
    transactions: list[TransactionOut]
    total_count: int
    purchases_cents: int
    refunds_cents: int


class TransactionIn(BaseModel):
    occurred_on: date
    amount_cents: int = Field(gt=0, le=MAX_AMOUNT_CENTS)
    kind: Kind = "purchase"
    merchant_slug: str | None = Field(default=None, max_length=150)
    merchant_text: str | None = Field(default=None, max_length=200)
    category_slug: str | None = Field(
        default=None, max_length=100, description="Defaults to the merchant's category."
    )
    user_card_id: UUID | None = Field(default=None, description="None = unknown card.")
    note: str | None = Field(default=None, max_length=1000)
    via_portal: bool = False
    paid_with_apple_pay: bool | None = Field(
        default=None, description="Paid with Apple Pay; None = the card's setting."
    )
    source: Literal["manual", "quick_add"] = "manual"


class TransactionUpdate(BaseModel):
    occurred_on: date | None = None
    amount_cents: int | None = Field(default=None, gt=0, le=MAX_AMOUNT_CENTS)
    kind: Kind | None = None
    merchant_slug: str | None = Field(default=None, max_length=150)
    merchant_text: str | None = Field(default=None, max_length=200)
    category_slug: str | None = Field(default=None, max_length=100)
    user_card_id: UUID | None = None
    note: str | None = Field(default=None, max_length=1000)
    via_portal: bool | None = None
    paid_with_apple_pay: bool | None = Field(
        default=None, description="Send null to go back to the card's setting."
    )


class TransactionQuery(BaseModel):
    """Filters for GET /transactions (query parameters)."""

    model_config = {"extra": "forbid"}

    date_from: date | None = Field(default=None, alias="from")
    date_to: date | None = Field(default=None, alias="to")
    user_card_id: UUID | None = None
    category: str | None = Field(default=None, max_length=100)
    q: str | None = Field(default=None, max_length=100, description="Merchant contains")
    limit: int = Field(default=50, ge=1, le=500)
    offset: int = Field(default=0, ge=0)


class QuickAddOut(BaseModel):
    id: UUID | None = Field(description="None for automatic suggestions (not saved yet).")
    merchant_text: str
    merchant: MerchantRef | None
    category: CategoryRef
    card: CardRef | None
    default_amount_cents: int | None
    suggested: bool = Field(description="True when derived from your most frequent merchants.")


class QuickAddResponse(BaseModel):
    presets: list[QuickAddOut]


class QuickAddIn(BaseModel):
    merchant_slug: str | None = Field(default=None, max_length=150)
    merchant_text: str | None = Field(default=None, max_length=200)
    category_slug: str | None = Field(default=None, max_length=100)
    user_card_id: UUID | None = None
    default_amount_cents: int | None = Field(default=None, gt=0, le=MAX_AMOUNT_CENTS)
