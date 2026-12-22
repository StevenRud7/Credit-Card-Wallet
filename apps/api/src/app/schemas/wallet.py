from __future__ import annotations

from datetime import date
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.catalog import CapPeriodName, CategoryRef, ProgramSummary
from app.schemas.spending import MerchantRef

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
    yours: bool = Field(default=False, description="Your own quarter terms, not the catalog's.")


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
    pays_with_apple_pay: bool = Field(
        description="You pay with Apple Pay on this card (rates that need it apply)."
    )
    apple_pay_rules: bool = Field(description="The card has rates that need Apple Pay.")
    rotating: list[QuarterStatus] = Field(
        description="This and announced later quarters, for rotating-category cards."
    )
    choice: ChoiceStatus | None = Field(description="For choose-your-category cards.")
    customized: bool = Field(
        default=False, description="You edited this card's terms (only for your account)."
    )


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
    pays_with_apple_pay: bool = True


class WalletCardUpdate(BaseModel):
    opened_on: date | None = None
    status: WalletStatus | None = None
    closed_on: date | None = None
    nickname: str | None = Field(default=None, max_length=100)
    notes: str | None = Field(default=None, max_length=2000)
    counts_toward_524: bool | None = None
    pays_with_apple_pay: bool | None = None
    member_id: UUID | None = Field(
        default=None, description="Move the card (and its spending and bills) to this member."
    )


# ---- Personal card edits (only ever change the signed-in user's own card) ----

UserMatchType = Literal["base", "category", "merchant", "portal"]


class CapOut(BaseModel):
    amount_cents: int
    period: CapPeriodName
    rate_after_cap: str


class CatalogRuleOut(BaseModel):
    id: UUID
    match_type: Literal["base", "category", "merchant", "portal", "rotating", "choice"]
    category: CategoryRef | None
    merchant: MerchantRef | None
    multiplier: str
    cap: CapOut | None
    valid_from: date
    valid_to: date | None
    notes: str | None
    hidden: bool = Field(description="You turned this rule off for your card.")
    apple_pay_only: bool = Field(default=False, description="Only when paying with Apple Pay.")


class YourRuleOut(BaseModel):
    id: UUID
    match_type: UserMatchType
    category: CategoryRef | None
    merchant: MerchantRef | None
    multiplier: str
    cap: CapOut | None
    valid_from: date | None
    valid_to: date | None
    note: str | None


class QuarterTermsOut(BaseModel):
    year: int
    quarter: int
    categories: list[CategoryRef]
    merchants: list[MerchantRef]
    multiplier: str | None
    cap_amount_cents: int | None
    requires_activation: bool
    yours: bool
    replaced: bool = Field(description="A catalog quarter your own terms replace.")
    note: str | None


class CardTermsResponse(BaseModel):
    user_card_id: UUID
    card_name: str
    customized: bool
    catalog_rules: list[CatalogRuleOut]
    your_rules: list[YourRuleOut]
    quarters: list[QuarterTermsOut] = Field(description="This quarter and later.")


class YourRuleIn(BaseModel):
    match_type: UserMatchType
    category_slug: str | None = Field(default=None, max_length=100)
    merchant_slug: str | None = Field(default=None, max_length=150)
    multiplier: str = Field(max_length=12, description='Points per dollar, e.g. "3" or "1.5".')
    cap_amount_cents: int | None = Field(default=None, gt=0)
    cap_period: CapPeriodName | None = None
    rate_after_cap: str | None = Field(default=None, max_length=12)
    valid_from: date | None = None
    valid_to: date | None = None
    note: str | None = Field(default=None, max_length=500)


class YourQuarterIn(BaseModel):
    category_slugs: list[str] = Field(default_factory=list, max_length=20)
    merchant_slugs: list[str] = Field(default_factory=list, max_length=20)
    multiplier: str = Field(max_length=12)
    cap_amount_cents: int | None = Field(
        default=None, gt=0, description="None: the card's usual rotating cap (if any)."
    )
    requires_activation: bool = True
    note: str | None = Field(default=None, max_length=500)
