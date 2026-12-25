"""Plain, immutable inputs for the rewards engine.

The services layer builds these from database rows. The engine never sees ORM objects,
sessions, or I/O. Identifiers are strings (catalog slugs or stringified UUIDs).

Units:
- money: integer cents (`*_cents`); negative transaction amounts are refunds
- multipliers: Decimal points-per-dollar (cash programs: "points" are cents, cpp = 1)
- cpp: Decimal cents per point
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal
from enum import StrEnum


class ProgramKind(StrEnum):
    CASH = "cash"
    POINTS = "points"
    MILES = "miles"


class EarnMatchType(StrEnum):
    BASE = "base"
    CATEGORY = "category"
    MERCHANT = "merchant"
    PORTAL = "portal"
    ROTATING = "rotating"
    CHOICE = "choice"


class CapPeriod(StrEnum):
    MONTH = "month"
    QUARTER = "quarter"
    CALENDAR_YEAR = "calendar_year"
    CARDMEMBER_YEAR = "cardmember_year"
    # One bucket for the life of the account (e.g. a promo's "up to $5,000 in purchases";
    # the rule's own end date ends the offer).
    LIFETIME = "lifetime"


def in_effect(valid_from: date, valid_to: date | None, on: date) -> bool:
    """Effective dating: `valid_from` inclusive, `valid_to` exclusive (None = current)."""
    return valid_from <= on and (valid_to is None or on < valid_to)


@dataclass(frozen=True, slots=True)
class Program:
    slug: str
    name: str
    kind: ProgramKind
    default_cpp: Decimal


@dataclass(frozen=True, slots=True)
class CapGroup:
    key: str
    amount_cents: int
    period: CapPeriod
    rate_after_cap: Decimal
    valid_from: date = date.min
    valid_to: date | None = None


@dataclass(frozen=True, slots=True)
class EarnRule:
    match_type: EarnMatchType
    multiplier: Decimal
    category: str | None = None
    merchant: str | None = None
    cap_group: str | None = None
    requires_activation: bool = False
    portal_only: bool = False
    valid_from: date = date.min
    valid_to: date | None = None
    note: str | None = None
    # Only purchases of at least this size qualify (e.g. "over $150").
    min_transaction_cents: int | None = None
    # Only during the first N months after the card was opened (intro rates).
    intro_months: int | None = None
    # Only when paying with Apple Pay (e.g. Apple Card's 2%). Skipped for a wallet card
    # whose holder says they don't pay with Apple Pay (`WalletCard.pays_with_apple_pay`).
    apple_pay_only: bool = False
    # Spend-ratio tiers, highest first or in any order: (min %, multiplier). The rate on
    # this rule's category is set by the card's OTHER spend in the same billing cycle as
    # a percentage of the spend in this category (e.g. Bilt housing: 25% -> 0.5x ...
    # 100% -> 1.25x). Below the lowest tier the rule earns 0x. `multiplier` is the top
    # rate (used for display).
    ratio_tiers: tuple[tuple[Decimal, Decimal], ...] = ()
    # Catalog row id (lets a user hide a rule on their own card) and whether the user added
    # this rule to their own copy of the card ("your edit" in explanations).
    rule_id: str | None = None
    user_defined: bool = False


@dataclass(frozen=True, slots=True)
class Exclusion:
    """Spending the card's bonus categories don't cover (e.g. superstores for groceries).

    Matches a transaction by its category (or its merchant's default category), or by
    merchant. A merchant-specific earn rule still applies to an excluded merchant.
    """

    category: str | None = None
    merchant: str | None = None
    note: str | None = None


@dataclass(frozen=True, slots=True)
class RotatingQuarter:
    year: int
    quarter: int
    categories: frozenset[str] = frozenset()
    merchants: frozenset[str] = frozenset()
    cap_group: str | None = None
    # A user's own quarter terms: its rate and activation override the card's rotating rule.
    multiplier: Decimal | None = None
    requires_activation: bool | None = None
    user_defined: bool = False


@dataclass(frozen=True, slots=True)
class PoolingRule:
    """Points earned on this card are worth `pools_into` points when the wallet holds any
    of `requires_any` (e.g. Freedom cash back -> Ultimate Rewards with a Sapphire).

    The qualifying card must belong to the SAME household member, unless `household` is
    set: then any household member's open qualifying card counts (the issuer lets points
    be combined across the household).
    """

    pools_into: str
    requires_any: frozenset[str]
    household: bool = False


class CreditFrequency(StrEnum):
    MONTHLY = "monthly"
    QUARTERLY = "quarterly"
    SEMIANNUAL = "semiannual"
    ANNUAL = "annual"
    EVERY_N_YEARS = "every_n_years"


class ResetBasis(StrEnum):
    # Calendar periods (months, quarters, Jan-Jun / Jul-Dec halves, calendar years).
    CALENDAR = "calendar"
    # Periods counted from the card's open date (anniversaries).
    CARDMEMBER_YEAR = "cardmember_year"


@dataclass(frozen=True, slots=True)
class Fee:
    """The card's annual fee. The fee for the first cardmember year (posted at opening) is
    `first_year_fee_cents` when set (e.g. "$0 intro annual fee"), else `annual_fee_cents`;
    every later year's fee posts on the open-date anniversary."""

    annual_fee_cents: int
    first_year_fee_cents: int | None = None
    valid_from: date = date.min
    valid_to: date | None = None

    def __post_init__(self) -> None:
        if self.annual_fee_cents < 0 or (self.first_year_fee_cents or 0) < 0:
            raise ValueError("fees can't be negative")


@dataclass(frozen=True, slots=True)
class Credit:
    """A statement credit worth `amount_cents` per period (see credits.py for periods).

    `every_n_years` is required for `EVERY_N_YEARS` (e.g. a Global Entry credit every 4
    years). With `unlock_spend_cents`, the credit is only earned once the card's net
    purchases in a calendar year reach that amount, and then for the rest of that year.
    """

    key: str
    name: str
    amount_cents: int
    frequency: CreditFrequency
    reset_basis: ResetBasis = ResetBasis.CALENDAR
    every_n_years: int | None = None
    unlock_spend_cents: int | None = None
    valid_from: date = date.min
    valid_to: date | None = None

    def __post_init__(self) -> None:
        if self.amount_cents <= 0:
            raise ValueError(f"credit {self.key}: amount must be positive")
        if self.frequency is CreditFrequency.EVERY_N_YEARS and (self.every_n_years or 0) < 1:
            raise ValueError(f"credit {self.key}: every_n_years must be at least 1")
        if self.unlock_spend_cents is not None and self.unlock_spend_cents <= 0:
            raise ValueError(f"credit {self.key}: unlock_spend_cents must be positive")


@dataclass(frozen=True, slots=True)
class SignupBonus:
    """A welcome offer: `points` in `program`, OR `cents` of cash, after spending
    `min_spend_cents` within `window_days` of opening (the open date is day 1).

    A rewards match (Discover's Cashback Match) adds `match_multiplier` x every reward the
    card earns in its first `match_days` days (the open date is day 1), paid after that
    period. An offer can be a match alone (no points or cents), or a fixed bonus plus a
    match.
    """

    min_spend_cents: int
    window_days: int
    points: int | None = None
    cents: int | None = None
    program: str | None = None
    match_multiplier: Decimal | None = None
    match_days: int | None = None
    valid_from: date = date.min
    valid_to: date | None = None

    def __post_init__(self) -> None:
        if self.points is not None and self.cents is not None:
            raise ValueError("a sign-up bonus has either points or cents, not both")
        if self.points is None and self.cents is None and self.match_multiplier is None:
            raise ValueError("a sign-up bonus needs points, cents or a rewards match")
        if self.points is not None and self.program is None:
            raise ValueError("a points sign-up bonus needs its program")
        if self.window_days <= 0 or self.min_spend_cents < 0:
            raise ValueError("a sign-up bonus needs a positive window and a minimum spend >= 0")
        if (self.match_multiplier is None) != (self.match_days is None):
            raise ValueError("a rewards match needs both a multiplier and a period")
        if self.match_multiplier is not None and (
            self.match_multiplier <= 0 or (self.match_days or 0) <= 0
        ):
            raise ValueError("a rewards match needs a positive multiplier and period")

    @property
    def has_fixed_reward(self) -> bool:
        return self.points is not None or self.cents is not None


@dataclass(frozen=True, slots=True)
class PointsAward:
    """A recurring award paid in points-equivalent, e.g. a free-night certificate.

    Valued at `points` x the program's cents-per-point (with the user's override).
    Periods and spend unlocking work like `Credit`'s.
    """

    key: str
    name: str
    program: str
    points: int
    frequency: CreditFrequency = CreditFrequency.ANNUAL
    reset_basis: ResetBasis = ResetBasis.CARDMEMBER_YEAR
    every_n_years: int | None = None
    unlock_spend_cents: int | None = None
    valid_from: date = date.min
    valid_to: date | None = None

    def __post_init__(self) -> None:
        if self.points <= 0:
            raise ValueError(f"award {self.key}: points must be positive")
        if self.frequency is CreditFrequency.EVERY_N_YEARS and (self.every_n_years or 0) < 1:
            raise ValueError(f"award {self.key}: every_n_years must be at least 1")
        if self.unlock_spend_cents is not None and self.unlock_spend_cents <= 0:
            raise ValueError(f"award {self.key}: unlock_spend_cents must be positive")


@dataclass(frozen=True, slots=True)
class CardTerms:
    """A card PRODUCT's earning terms (all effective-dated rows, the engine filters)."""

    slug: str
    name: str
    program: str
    earn_rules: tuple[EarnRule, ...]
    cap_groups: tuple[CapGroup, ...] = ()
    exclusions: tuple[Exclusion, ...] = ()
    rotating: tuple[RotatingQuarter, ...] = ()
    pooling: tuple[PoolingRule, ...] = ()
    # "Top eligible category each billing cycle" cards (e.g. Citi Custom Cash): the
    # choice rules apply to whichever of these categories the card spent most on that
    # cycle. Empty for user-picked choice cards.
    auto_choice: frozenset[str] = frozenset()
    # Phase 2 value terms (fee check, credits, sign-up bonus, fit). All effective-dated.
    fees: tuple[Fee, ...] = ()
    credits: tuple[Credit, ...] = ()
    signup_bonuses: tuple[SignupBonus, ...] = ()
    awards: tuple[PointsAward, ...] = ()


@dataclass(frozen=True, slots=True)
class ChoiceSelection:
    category: str
    valid_from: date = date.min
    valid_to: date | None = None


@dataclass(frozen=True, slots=True)
class WalletCard:
    """A card a user holds (product + dates + per-card user state)."""

    id: str
    card: CardTerms
    opened_on: date
    closed_on: date | None = None
    # (year, quarter) pairs the user activated rotating categories for.
    activations: frozenset[tuple[int, int]] = frozenset()
    choice_selections: tuple[ChoiceSelection, ...] = ()
    nickname: str | None = None
    # Derived from the card's own transactions (see cycles.py), never set by hand:
    # (rule category, cycle start) -> (other spend cents, spend in that category cents).
    cycle_spend: Mapping[tuple[str, date], tuple[int, int]] = field(default_factory=dict)
    # Household member holding the card (pooling, see PoolingRule). None = the only /
    # primary member; two None ids count as the same member.
    member_id: str | None = None
    # The holder pays with Apple Pay where it's accepted (rules marked `apple_pay_only`
    # apply). On by default: hypothetical cards assume it too.
    pays_with_apple_pay: bool = True

    def is_open_on(self, on: date) -> bool:
        return self.opened_on <= on and (self.closed_on is None or on < self.closed_on)

    @property
    def label(self) -> str:
        return self.nickname or self.card.name


@dataclass(frozen=True, slots=True)
class Spend:
    """What is being bought: the part of a transaction the earn rules look at."""

    occurred_on: date
    amount_cents: int
    category: str
    merchant: str | None = None
    # The merchant's catalog default category (used for exclusions, e.g. superstores).
    merchant_category: str | None = None
    via_portal: bool = False
    # Paid with Apple Pay (True/False); None = each card's own setting
    # (`WalletCard.pays_with_apple_pay`). Bills never get Apple Pay rates either way.
    apple_pay: bool | None = None


@dataclass(frozen=True, slots=True)
class Transaction:
    id: str
    spend: Spend
    # Wallet card used; None = unknown card.
    user_card_id: str | None = None


@dataclass(frozen=True, slots=True)
class EngineContext:
    """Catalog-wide data the engine needs, plus the user's valuation overrides."""

    programs: dict[str, Program]
    # category slug -> parent slug (None for top-level). Rules on a parent category
    # also match its children (e.g. "travel" matches "airfare").
    category_parents: dict[str, str | None] = field(default_factory=dict)
    # User cents-per-point overrides by program slug.
    cpp_overrides: dict[str, Decimal] = field(default_factory=dict)
    # Memo of category -> lineage (earn.category_lineage). Treat the context as
    # immutable once built: the memo assumes `category_parents` never changes.
    lineage_memo: dict[str, frozenset[str]] = field(default_factory=dict, compare=False, repr=False)
    # Categories where Apple Pay usually isn't possible (bills paid by bank transfer,
    # autopay or card number). Apple Pay-only rules skip spending in them or their children.
    no_apple_pay: frozenset[str] = frozenset()
    # Display names for category, merchant and card slugs (explanations use them).
    names: dict[str, str] = field(default_factory=dict, compare=False, repr=False)

    def name(self, slug: str) -> str:
        """A category/merchant/card slug's display name (the slug if unknown)."""
        return self.names.get(slug, slug)
