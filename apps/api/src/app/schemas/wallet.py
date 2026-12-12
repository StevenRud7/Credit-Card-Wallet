from __future__ import annotations

from datetime import date
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.catalog import CategoryRef, ProgramSummary

WalletStatus = Literal["open", "closed", "product_changed"]


class WalletCatalogCard(BaseModel):
    """The catalog product behind a wallet card (never an account: no numbers of any kind)."""

    slug: str
    name: str
    issuer: str
    network: str
    color: str
    program: ProgramSummary
    annual_fee_cents: int | None
    last_verified_on: date | None


class MemberRef(BaseModel):
    id: UUID
    name: str


class QuarterStatus(BaseModel):
    year: int
    quarter: int = Field(ge=1, le=4)
    categories: list[str]
    activated: bool = Field(description="You told us you activated this quarter.")
    activation_deadline: date | None
    current: bool


class ChoiceStatus(BaseModel):
    options: list[CategoryRef]
    selected: CategoryRef | None
    change_frequency: Literal["monthly", "quarterly", "anytime", "annually", "automatic"] = Field(
        description="'automatic': the card's top eligible category each billing cycle."
    )


class ChoiceIn(BaseModel):
    category_slug: str = Field(max_length=100)


class WalletCard(BaseModel):
    id: UUID
    card: WalletCatalogCard
    member: MemberRef
    opened_on: date
    closed_on: date | None
    status: WalletStatus
    nickname: str | None
    notes: str | None
    counts_toward_524: bool
    rotating: list[QuarterStatus] = Field(
        description="This and announced later quarters, for rotating-category cards."
    )
    choice: ChoiceStatus | None = Field(description="For choose-your-category cards.")


class WalletCardsResponse(BaseModel):
    cards: list[WalletCard]


class WalletCardCreate(BaseModel):
    card_slug: str = Field(max_length=150)
    opened_on: date
    status: WalletStatus = "open"
    closed_on: date | None = None
    nickname: str | None = Field(default=None, max_length=100)
    notes: str | None = Field(default=None, max_length=2000)
    member_id: UUID | None = Field(default=None, description="Defaults to your primary member.")
    counts_toward_524: bool = True


class WalletCardUpdate(BaseModel):
    opened_on: date | None = None
    status: WalletStatus | None = None
    closed_on: date | None = None
    nickname: str | None = Field(default=None, max_length=100)
    notes: str | None = Field(default=None, max_length=2000)
    counts_toward_524: bool | None = None
