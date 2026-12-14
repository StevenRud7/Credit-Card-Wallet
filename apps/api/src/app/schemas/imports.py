"""CSV import of normalized rows (PROJECT_BRIEF.md 4.1, 10.3, 11).

The file is parsed in the browser; only these normalized rows are sent. Every text field
is refused if it holds anything shaped like a card or account number, and unknown
columns are refused (there is no field for card numbers, last-4 digits or expiry dates).
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

from app.schemas.catalog import CategoryRef
from app.schemas.spending import MAX_AMOUNT_CENTS, CardRef, MerchantRef
from app.services.imports import MAX_IMPORT_ROWS, looks_like_account_number

CARD_NUMBER_MESSAGE = "looks like a card or account number; remove it and try again"


def _no_account_numbers(value: str | None) -> str | None:
    if value is not None and looks_like_account_number(value):
        raise ValueError(CARD_NUMBER_MESSAGE)
    return value


class ImportRowIn(BaseModel):
    model_config = {"extra": "forbid"}

    occurred_on: date
    amount_cents: int = Field(
        ge=-MAX_AMOUNT_CENTS,
        le=MAX_AMOUNT_CENTS,
        description="Negative = refund (unless `kind` says otherwise). Never 0.",
    )
    kind: Literal["purchase", "refund"] | None = Field(
        default=None, description="When given, it decides the sign."
    )
    merchant_text: str = Field(min_length=1, max_length=200)
    category: str | None = Field(
        default=None, max_length=100, description="Category slug or name; blank = from merchant."
    )
    user_card_id: UUID | None = Field(default=None, description="None = unknown card.")
    note: str | None = Field(default=None, max_length=500)

    _check_text = field_validator("merchant_text", "category", "note")(_no_account_numbers)


class ImportIn(BaseModel):
    model_config = {"extra": "forbid"}

    rows: list[ImportRowIn] = Field(min_length=1, max_length=MAX_IMPORT_ROWS)
    source_label: str | None = Field(
        default=None, max_length=100, description="e.g. the file name, for your import history."
    )

    _check_label = field_validator("source_label")(_no_account_numbers)


class ImportRowOut(BaseModel):
    index: int = Field(description="Position in the request's rows (0-based).")
    occurred_on: date
    kind: Literal["purchase", "refund"]
    amount_cents: int = Field(description="Always positive; `kind` says purchase or refund.")
    merchant_text: str
    merchant: MerchantRef | None = Field(description="Catalog merchant it matched, if any.")
    category: CategoryRef | None
    category_source: Literal["merchant", "user", "import_rule"] | None = Field(
        description="merchant: the merchant's category; user: from the file; import_rule: "
        "guessed from a merchant name inside the description."
    )
    card: CardRef | None
    note: str | None
    errors: list[str] = Field(description="Fix these before importing.")
    duplicate: Literal["existing", "in_file"] | None = Field(
        description="Same date, amount, merchant and card as a logged transaction or an "
        "earlier row."
    )
    duplicate_of_row: int | None


class ImportPreviewResponse(BaseModel):
    rows: list[ImportRowOut]
    row_count: int
    error_count: int = Field(description="Rows with errors.")
    duplicate_count: int


class ImportBatchOut(BaseModel):
    id: UUID
    created_at: datetime
    source_label: str | None
    row_count: int = Field(description="Rows imported.")
    remaining_count: int = Field(description="Of those, still in your transactions.")


class ImportBatchesResponse(BaseModel):
    batches: list[ImportBatchOut]


class ImportUndoResponse(BaseModel):
    removed_count: int
