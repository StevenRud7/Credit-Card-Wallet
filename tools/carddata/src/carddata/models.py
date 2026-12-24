"""Pydantic models for every card-data file: the single source of truth for the formats.

JSON Schemas in card-data/schema/ are generated from these (`carddata schema`).
Field names follow the database schema (PROJECT_BRIEF.md 7). Money is integer cents,
rates are Decimals, dates are ISO dates. Unknown keys are rejected.
"""

from __future__ import annotations

import re
from datetime import date
from decimal import Decimal
from enum import StrEnum
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

SLUG = r"^[a-z0-9]+(?:-[a-z0-9]+)*$"
CATEGORY_SLUG = r"^[a-z0-9]+(?:_[a-z0-9]+)*$"
HEX = r"^#[0-9a-fA-F]{6}$"


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)


# ---------------------------------------------------------------- enums


class ProgramKind(StrEnum):
    CASH = "cash"
    POINTS = "points"
    MILES = "miles"


class DataStatus(StrEnum):
    DRAFT = "draft"
    NEEDS_REVIEW = "needs_review"
    VERIFIED = "verified"
    RETIRED = "retired"


class CardStatus(StrEnum):
    AVAILABLE = "available"
    CLOSED_TO_NEW_APPLICANTS = "closed_to_new_applicants"
    DISCONTINUED = "discontinued"


class CardKind(StrEnum):
    PERSONAL = "personal"
    BUSINESS = "business"


class Priority(StrEnum):
    TOP = "top"
    NORMAL = "normal"


class CapPeriod(StrEnum):
    MONTH = "month"
    QUARTER = "quarter"
    CALENDAR_YEAR = "calendar_year"
    CARDMEMBER_YEAR = "cardmember_year"
    LIFETIME = "lifetime"  # one bucket for the account's life (a promo's total limit)


class MatchType(StrEnum):
    BASE = "base"
    CATEGORY = "category"
    MERCHANT = "merchant"
    PORTAL = "portal"
    ROTATING = "rotating"
    CHOICE = "choice"


class CreditFrequency(StrEnum):
    MONTHLY = "monthly"
    QUARTERLY = "quarterly"
    SEMIANNUAL = "semiannual"
    ANNUAL = "annual"
    EVERY_N_YEARS = "every_n_years"


class ResetBasis(StrEnum):
    CALENDAR = "calendar"
    CARDMEMBER_YEAR = "cardmember_year"


class Confidence(StrEnum):
    OFFICIAL = "official"
    WIDELY_REPORTED = "widely_reported"
    ANECDOTAL = "anecdotal"


class IssuerRuleType(StrEnum):
    MAX_NEW_ACCOUNTS_IN_WINDOW = "max_new_accounts_in_window"
    BONUS_ONCE_PER_LIFETIME = "bonus_once_per_lifetime"
    BONUS_COOLDOWN_MONTHS = "bonus_cooldown_months"
    APPLICATION_VELOCITY = "application_velocity"
    MAX_OPEN_CARDS = "max_open_cards"
    # Not approved while you hold (any of) the named cards, e.g. Chase's IHG family.
    NOT_WHILE_HOLDING = "not_while_holding"
    CUSTOM = "custom"


class RuleEffect(StrEnum):
    NO_APPROVAL = "no_approval"  # the application is usually declined
    NO_BONUS = "no_bonus"  # approved, but the welcome offer isn't paid


class BonusTrigger(StrEnum):
    HELD = "held"  # you have or had the card
    BONUS_RECEIVED = "bonus_received"  # you received its new-cardmember bonus
    OPENED = "opened"  # you opened the card (even if since closed)


class SharingScope(StrEnum):
    """Who a program's points can be moved to (other than your own accounts)."""

    NONE = "none"  # your own accounts only
    AUTHORIZED_USERS = "authorized_users"  # e.g. an additional card member's partner account
    HOUSEHOLD = "household"  # members of your household
    ANYONE = "anyone"  # any other member of the program


class ProductChangeKind(StrEnum):
    DOWNGRADE = "downgrade"
    UPGRADE = "upgrade"
    LATERAL = "lateral"


# ---------------------------------------------------------------- reference files


class Issuer(Strict):
    slug: str = Field(pattern=SLUG)
    name: str
    website: str | None = None
    # Domains whose pages count as an "issuer source" when verifying a card.
    domains: list[str] = Field(default_factory=list)


class IssuersFile(Strict):
    issuers: list[Issuer]


class Network(Strict):
    slug: str = Field(pattern=SLUG)
    name: str


class NetworksFile(Strict):
    networks: list[Network]


class HouseholdSharing(Strict):
    """Whether a program's points can be moved to other people, researched per program.

    `scope` is the widest group that can RECEIVE points. Pooling across household members
    makes sense when `scope` is household or anyone and `fee_free` is true."""

    allowed: bool
    scope: SharingScope
    fee_free: bool = True
    fee: str | None = None  # plain words, e.g. "$0.01 per mile + $30 per transfer"
    max_recipients: int | None = Field(default=None, gt=0)
    annual_limit_points: int | None = Field(default=None, gt=0)  # sent per calendar year
    conditions: str | None = None
    notes: str | None = None
    effective_from: date | None = None  # when the current rule took effect, if known
    confidence: Confidence
    sources: list[str] = Field(min_length=1)
    last_reviewed_on: date

    @model_validator(mode="after")
    def _consistent(self) -> HouseholdSharing:
        if self.allowed != (self.scope is not SharingScope.NONE):
            raise ValueError("allowed must be false exactly when scope is none")
        if self.allowed and self.fee_free == (self.fee is not None):
            raise ValueError("give `fee` exactly when the transfer isn't fee-free")
        return self


class Program(Strict):
    slug: str = Field(pattern=SLUG)
    name: str
    kind: ProgramKind
    issuer: str | None = None
    is_transferable: bool = False
    data_status: DataStatus = DataStatus.NEEDS_REVIEW
    # None = not researched yet.
    household_sharing: HouseholdSharing | None = None


class ProgramsFile(Strict):
    programs: list[Program]


class Valuation(Strict):
    program: str = Field(pattern=SLUG)
    cpp: Decimal = Field(ge=0)
    source: str
    updated_on: date
    data_status: DataStatus = DataStatus.NEEDS_REVIEW


class ValuationsFile(Strict):
    valuations: list[Valuation]


class Category(Strict):
    slug: str = Field(pattern=CATEGORY_SLUG)
    name: str
    parent: str | None = None
    description: str | None = None
    # False where purchases are usually bills paid by bank transfer, autopay or the card
    # number, so Apple Pay-only rates (Apple Card's 2%) don't apply. Children inherit it.
    apple_pay_accepted: bool = True


class CategoriesFile(Strict):
    categories: list[Category]


# Required `params` keys per rule type (the planner's evaluators rely on them). Shapes:
#   max_new_accounts_in_window / application_velocity:
#     {effect, max_accounts, window: {months: N} | {days: N},
#      counts: {issuers: all|same, card_kinds: [personal, business],
#               include_authorized_users: bool, cards?: [slug]}}
#     `max_accounts` is the most accounts that may ALREADY have been opened in the window
#     for an application to pass (Chase 5/24 -> 4). max_new_accounts_in_window counts every
#     issuer; application_velocity counts the issuer's own cards (`cards` narrows it).
#   max_open_cards: {effect, max_open, counts: {...as above}}
#   bonus_once_per_lifetime: {effect, trigger: held|bonus_received|opened,
#                             on: this_card | [slug]}
#   bonus_cooldown_months: {effect, months, trigger, on: this_card | [slug]}
#   not_while_holding: {effect, on: this_card | [slug]}
#   custom: {effect} (shown to the user, not evaluated)
RULE_PARAMS: dict[IssuerRuleType, tuple[str, ...]] = {
    IssuerRuleType.MAX_NEW_ACCOUNTS_IN_WINDOW: ("effect", "max_accounts", "window", "counts"),
    IssuerRuleType.APPLICATION_VELOCITY: ("effect", "max_accounts", "window", "counts"),
    IssuerRuleType.MAX_OPEN_CARDS: ("effect", "max_open", "counts"),
    IssuerRuleType.BONUS_ONCE_PER_LIFETIME: ("effect", "trigger", "on"),
    IssuerRuleType.BONUS_COOLDOWN_MONTHS: ("effect", "months", "trigger", "on"),
    IssuerRuleType.NOT_WHILE_HOLDING: ("effect", "on"),
    IssuerRuleType.CUSTOM: ("effect",),
}


def rule_card_slugs(rule: IssuerRule) -> set[str]:
    """Every card slug a rule names (scope, `on`, counted cards)."""
    names: set[str] = set(rule.scope.get("cards") or [])
    on = rule.params.get("on")
    if isinstance(on, list):
        names |= set(on)
    counts = rule.params.get("counts")
    if isinstance(counts, dict):
        names |= set(counts.get("cards") or [])
    return names


class IssuerRule(Strict):
    slug: str = Field(pattern=SLUG)
    issuer: str
    name: str
    rule_type: IssuerRuleType
    params: dict[str, Any] = Field(default_factory=dict)
    # Which applications it applies to: {all_issuer_cards: true, card_kind: personal} or
    # {cards: [slug, ...]}.
    scope: dict[str, Any] = Field(default_factory=dict)
    confidence: Confidence
    sources: list[str] = Field(default_factory=list)
    last_reviewed_on: date | None = None
    explanation: str
    notes: str | None = None  # research notes: disagreements, what's unconfirmed
    data_status: DataStatus = DataStatus.NEEDS_REVIEW

    @model_validator(mode="after")
    def _params(self) -> IssuerRule:
        missing = [k for k in RULE_PARAMS[self.rule_type] if k not in self.params]
        if missing:
            raise ValueError(f"{self.rule_type.value} rules need params {missing}")
        RuleEffect(self.params["effect"])
        if "trigger" in self.params:
            BonusTrigger(self.params["trigger"])
        window = self.params.get("window")
        if window is not None and (
            not isinstance(window, dict)
            or len(window) != 1
            or not set(window) <= {"months", "days"}
        ):
            raise ValueError("window must be {months: N} or {days: N}")
        on = self.params.get("on")
        if on is not None and on != "this_card" and not isinstance(on, list):
            raise ValueError("`on` must be this_card or a list of card slugs")
        if not (self.scope.get("all_issuer_cards") or self.scope.get("cards")):
            raise ValueError("scope needs all_issuer_cards: true or a cards list")
        return self


class IssuerRulesFile(Strict):
    rules: list[IssuerRule]


class Effective(Strict):
    valid_from: date
    valid_to: date | None = None

    @model_validator(mode="after")
    def _range(self) -> Effective:
        if self.valid_to is not None and self.valid_to <= self.valid_from:
            raise ValueError("valid_to must be after valid_from")
        return self


class TransferPartner(Effective):
    from_program: str
    to_program: str
    ratio_from: int = Field(gt=0)
    ratio_to: int = Field(gt=0)
    # This ratio applies only when the account holds one of these cards (e.g. Chase's
    # Hyatt 1:1 with a Sapphire Reserve, 4:3 with a Sapphire Preferred). Empty = any card
    # that can transfer.
    requires_any: list[str] = Field(default_factory=list)
    notes: str | None = None
    sources: list[str] = Field(min_length=1)


class TransferPartnersFile(Strict):
    transfer_partners: list[TransferPartner] = Field(default_factory=list)


class ProductChangePath(Strict):
    from_card: str
    to_card: str
    kind: ProductChangeKind
    confidence: Confidence
    notes: str | None = None
    sources: list[str] = Field(min_length=1)


class ProductChangePathsFile(Strict):
    product_change_paths: list[ProductChangePath] = Field(default_factory=list)


class RotatingEntry(Strict):
    card: str
    categories: list[str] = Field(default_factory=list)
    merchants: list[str] = Field(default_factory=list)
    cap_group: str | None = None
    activation_start: date | None = None
    activation_deadline: date | None = None
    sources: list[str] = Field(default_factory=list)


class RotatingFile(Strict):
    year: int
    quarter: int = Field(ge=1, le=4)
    cards: list[RotatingEntry] = Field(default_factory=list)


class Merchant(Strict):
    slug: str = Field(pattern=SLUG)
    name: str
    aliases: list[str] = Field(default_factory=list)
    default_category: str
    confidence: Literal["high", "medium", "low"]
    source: str | None = None
    notes: str | None = None


class MerchantsFile(Strict):
    merchants: list[Merchant]


class ChangelogEntry(Strict):
    date: date
    card: str | None = None
    summary: str
    details: str | None = None


class ChangelogFile(Strict):
    entries: list[ChangelogEntry] = Field(default_factory=list)


# ---------------------------------------------------------------- card file


class Fee(Effective):
    annual_fee_cents: int = Field(ge=0)
    first_year_fee_cents: int | None = Field(default=None, ge=0)
    fx_fee_bps: int | None = Field(default=None, ge=0)


class EarnMatch(Strict):
    type: MatchType
    category: str | None = None
    merchant: str | None = None

    @model_validator(mode="after")
    def _targets(self) -> EarnMatch:
        if self.type is MatchType.CATEGORY and not self.category:
            raise ValueError("category rules need `category`")
        if self.type is MatchType.MERCHANT and not self.merchant:
            raise ValueError("merchant rules need `merchant`")
        return self


class RatioTier(Strict):
    min_pct: Decimal = Field(ge=0)
    multiplier: Decimal = Field(ge=0)


class Earn(Effective):
    match: EarnMatch
    multiplier: Decimal = Field(ge=0)
    cap_group: str | None = None
    requires_activation: bool = False
    portal_only: bool = False
    # Only purchases of at least this size qualify (e.g. "over $150").
    min_transaction_cents: int | None = Field(default=None, gt=0)
    # Only during the first N months after account opening (intro rates).
    intro_months: int | None = Field(default=None, gt=0)
    # Only when paying with Apple Pay (Apple Card's 2% and most of its 3% merchants). Users
    # who don't pay with Apple Pay can switch these rules off for their card.
    apple_pay_only: bool = False
    # The rate is set by the card's other spend in the billing cycle as a % of this
    # category's spend (Bilt housing). Below the lowest tier: 0x.
    ratio_tiers: list[RatioTier] = Field(default_factory=list)
    notes: str | None = None

    @model_validator(mode="after")
    def _tiers(self) -> Earn:
        if self.ratio_tiers:
            if self.match.type is not MatchType.CATEGORY:
                raise ValueError("ratio_tiers need a category rule")
            if self.multiplier != max(t.multiplier for t in self.ratio_tiers):
                raise ValueError("a tiered rule's multiplier must be its top tier's")
        return self


class CapGroup(Effective):
    id: str = Field(pattern=SLUG)
    amount_cents: int = Field(gt=0)
    period: CapPeriod
    rate_after_cap: Decimal = Field(default=Decimal(1), ge=0)


class Exclusion(Strict):
    category: str | None = None
    merchant: str | None = None
    note: str | None = None

    @model_validator(mode="after")
    def _one(self) -> Exclusion:
        if (self.category is None) == (self.merchant is None):
            raise ValueError("an exclusion needs exactly one of category or merchant")
        return self


class MatchHints(Strict):
    keywords: list[str] = Field(default_factory=list)
    categories: list[str] = Field(default_factory=list)
    merchants: list[str] = Field(default_factory=list)


class Credit(Effective):
    id: str = Field(pattern=SLUG)
    name: str
    amount_cents: int = Field(gt=0)
    frequency: CreditFrequency
    every_n_years: int | None = Field(default=None, ge=1)
    reset_basis: ResetBasis
    match_hints: MatchHints = Field(default_factory=MatchHints)
    enrollment_required: bool = False
    # Earned only after this much spend on the card in a calendar year.
    unlock_spend_cents: int | None = Field(default=None, gt=0)
    notes: str | None = None


class BonusReward(Strict):
    points: int | None = Field(default=None, gt=0)
    cents: int | None = Field(default=None, gt=0)
    program: str | None = None

    @model_validator(mode="after")
    def _one(self) -> BonusReward:
        if (self.points is None) == (self.cents is None):
            raise ValueError("a bonus reward needs exactly one of points or cents")
        return self


class RewardsMatch(Strict):
    """A first-year rewards match (Discover's Cashback Match): `multiplier` x every reward
    the card earns in its first `days` days (the open date is day 1), paid after that."""

    multiplier: Decimal = Field(gt=0)
    days: int = Field(default=365, gt=0)


class SignupBonus(Effective):
    # A fixed reward, a rewards match, or both. A match alone has no minimum spend
    # (min_spend_cents 0) and its window is the match period.
    reward: BonusReward | None = None
    rewards_match: RewardsMatch | None = None
    min_spend_cents: int = Field(ge=0)
    window_days: int = Field(gt=0)
    conditions: dict[str, Any] = Field(default_factory=dict)
    eligibility_notes: str | None = None
    is_public_offer: bool = True

    @model_validator(mode="after")
    def _has_reward(self) -> SignupBonus:
        if self.reward is None and self.rewards_match is None:
            raise ValueError("a sign-up bonus needs a reward, a rewards_match, or both")
        return self


class ChangeFrequency(StrEnum):
    MONTHLY = "monthly"
    QUARTERLY = "quarterly"
    ANYTIME = "anytime"
    ANNUALLY = "annually"
    AUTOMATIC = "automatic"  # the card's top eligible category each billing cycle


class ChoiceOptions(Strict):
    """Categories a "choose your category" card lets the user pick from (a `choice` earn
    rule applies to the user's current pick)."""

    categories: list[str] = Field(min_length=1)
    change_frequency: ChangeFrequency
    notes: str | None = None


class Pooling(Strict):
    pools_into: str
    requires_any: list[str]
    # The issuer also lets these points move into a HOUSEHOLD member's account that holds
    # a qualifying card (e.g. Freedom points into a spouse's Sapphire).
    household: bool = False


class PointAward(Effective):
    """Awards valued in points rather than cash: anniversary free nights (valued at their
    points cap), anniversary bonus points, spend-unlocked free nights."""

    id: str = Field(pattern=SLUG)
    name: str
    program: str
    points: int = Field(gt=0)
    # Same periods as credits (matches the engine's PointsAward).
    frequency: CreditFrequency = CreditFrequency.ANNUAL
    every_n_years: int | None = Field(default=None, ge=1)
    reset_basis: ResetBasis
    # Earned only after this much spend on the card in the reset period.
    unlock_spend_cents: int | None = Field(default=None, gt=0)
    notes: str | None = None

    @model_validator(mode="after")
    def _every_n(self) -> PointAward:
        if (self.frequency is CreditFrequency.EVERY_N_YEARS) != (self.every_n_years is not None):
            raise ValueError("every_n_years is set exactly when frequency is every_n_years")
        return self


class Provenance(Strict):
    source: str  # "opencard@<sha>", "benefits@<sha>", "issuer", "manual"
    verified_on: date | None = None


class UpstreamEarn(Strict):
    label: str
    multiplier: Decimal
    targets: list[str] = Field(
        default_factory=list
    )  # e.g. "category:dining", "portal:travel_general"
    cap_cents: int | None = None
    cap_period: str | None = None
    note: str | None = None


class UpstreamSnapshot(Strict):
    """One source's view of a card, normalized to our vocabulary (side-by-side review)."""

    ref: str  # "<source>@<sha>:<path>"
    name: str
    issuer: str | None = None
    network: str | None = None
    card_kind: CardKind = CardKind.PERSONAL
    status: CardStatus | None = None
    annual_fee_cents: int | None = None
    first_year_fee_cents: int | None = None
    fx_fee_bps: int | None = None
    program: str | None = None
    base_multiplier: Decimal | None = None
    earn: list[UpstreamEarn] = Field(default_factory=list)
    signup_bonus: SignupBonus | None = None
    credits: list[Credit] = Field(default_factory=list)
    public_url: str | None = None
    last_verified: date | None = None
    sources: list[str] = Field(default_factory=list)
    exclusions: list[str] = Field(default_factory=list)  # category slugs
    notes: list[str] = Field(default_factory=list)
    unmapped: list[str] = Field(default_factory=list)


class CardFile(Strict):
    slug: str = Field(pattern=SLUG)
    name: str
    issuer: str
    network: str
    card_kind: CardKind = CardKind.PERSONAL
    program: str | None = None
    color: str = Field(pattern=HEX)
    status: CardStatus = CardStatus.AVAILABLE
    data_status: DataStatus = DataStatus.DRAFT
    last_verified_on: date | None = None
    priority: Priority = Priority.NORMAL
    public_url: str | None = None
    fees: list[Fee] = Field(default_factory=list)
    earn: list[Earn] = Field(default_factory=list)
    cap_groups: list[CapGroup] = Field(default_factory=list)
    exclusions: list[Exclusion] = Field(default_factory=list)
    credits: list[Credit] = Field(default_factory=list)
    signup_bonuses: list[SignupBonus] = Field(default_factory=list)
    pooling: list[Pooling] = Field(default_factory=list)
    choice_options: list[ChoiceOptions] = Field(default_factory=list)
    point_awards: list[PointAward] = Field(default_factory=list)
    provenance: dict[str, Provenance] = Field(default_factory=dict)
    sources: list[str] = Field(default_factory=list)
    # Drafts only: per-source normalized values and things the importer couldn't map.
    upstream: dict[str, UpstreamSnapshot] = Field(default_factory=dict)
    draft_notes: list[str] = Field(default_factory=list)

    @field_validator("public_url")
    @classmethod
    def _plain_url(cls, value: str | None) -> str | None:
        if value is not None and not re.match(r"^https://", value):
            raise ValueError("public_url must be an https URL")
        return value

    @model_validator(mode="after")
    def _verified_rules(self) -> CardFile:
        if self.data_status is DataStatus.VERIFIED:
            if self.last_verified_on is None:
                raise ValueError("verified cards need last_verified_on")
            if not self.sources:
                raise ValueError("verified cards need at least one source URL")
            if self.upstream or self.draft_notes:
                raise ValueError("verified cards must not carry upstream/draft_notes blocks")
        return self


class ManifestSource(Strict):
    name: str
    repo_url: str
    branch: str
    commit_sha: str
    fetched_at: str
    licenses: dict[str, str]
    license_sha256: dict[str, str]


class Manifest(Strict):
    sources: dict[str, ManifestSource] = Field(default_factory=dict)


# File kinds -> model, used by validate and the JSON Schema export.
FILE_MODELS: dict[str, type[BaseModel]] = {
    "issuers": IssuersFile,
    "networks": NetworksFile,
    "programs": ProgramsFile,
    "valuations": ValuationsFile,
    "categories": CategoriesFile,
    "issuer-rules": IssuerRulesFile,
    "transfer-partners": TransferPartnersFile,
    "product-change-paths": ProductChangePathsFile,
    "rotating": RotatingFile,
    "merchants": MerchantsFile,
    "card": CardFile,
    "changelog": ChangelogFile,
    "manifest": Manifest,
}
