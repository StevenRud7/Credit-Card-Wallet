"""Enumerations shared by models and API schemas (values are what is stored)."""

from enum import StrEnum

# Shared with the rewards engine (single source of truth; the domain never imports models).
from app.domain.types import CapPeriod as CapPeriod
from app.domain.types import EarnMatchType as EarnMatchType
from app.domain.types import ProgramKind as ProgramKind

# ---- Catalog ----


class CardKind(StrEnum):
    PERSONAL = "personal"
    BUSINESS = "business"


class CardStatus(StrEnum):
    AVAILABLE = "available"
    CLOSED_TO_NEW_APPLICANTS = "closed_to_new_applicants"
    DISCONTINUED = "discontinued"


class DataStatus(StrEnum):
    DRAFT = "draft"
    NEEDS_REVIEW = "needs_review"
    VERIFIED = "verified"
    RETIRED = "retired"


class VerificationPriority(StrEnum):
    TOP = "top"  # re-verify weekly
    NORMAL = "normal"  # re-verify monthly


class BaseOrBonus(StrEnum):
    BASE = "base"
    BONUS = "bonus"


class CreditFrequency(StrEnum):
    MONTHLY = "monthly"
    QUARTERLY = "quarterly"
    SEMIANNUAL = "semiannual"
    ANNUAL = "annual"
    EVERY_N_YEARS = "every_n_years"


class ResetBasis(StrEnum):
    CALENDAR = "calendar"
    CARDMEMBER_YEAR = "cardmember_year"


class ChangeFrequency(StrEnum):
    MONTHLY = "monthly"
    QUARTERLY = "quarterly"
    ANYTIME = "anytime"
    ANNUALLY = "annually"
    # Not picked by the user: the card's top eligible category each billing cycle.
    AUTOMATIC = "automatic"


class IssuerRuleType(StrEnum):
    MAX_NEW_ACCOUNTS_IN_WINDOW = "max_new_accounts_in_window"
    BONUS_ONCE_PER_LIFETIME = "bonus_once_per_lifetime"
    BONUS_COOLDOWN_MONTHS = "bonus_cooldown_months"
    APPLICATION_VELOCITY = "application_velocity"
    MAX_OPEN_CARDS = "max_open_cards"
    # Not approved while you hold (any of) the named cards.
    NOT_WHILE_HOLDING = "not_while_holding"
    CUSTOM = "custom"


class HouseholdSharingScope(StrEnum):
    """Who a program's points can be moved to (besides your own accounts)."""

    NONE = "none"
    AUTHORIZED_USERS = "authorized_users"
    HOUSEHOLD = "household"
    ANYONE = "anyone"


class ProductChangeKind(StrEnum):
    DOWNGRADE = "downgrade"
    UPGRADE = "upgrade"
    LATERAL = "lateral"


class RuleConfidence(StrEnum):
    OFFICIAL = "official"
    WIDELY_REPORTED = "widely_reported"
    ANECDOTAL = "anecdotal"


class MerchantConfidence(StrEnum):
    HIGH = "high"
    MEDIUM = "medium"
    LOW = "low"


class CodingStatus(StrEnum):
    REPORTED = "reported"
    CONFIRMED = "confirmed"
    REJECTED = "rejected"


class DataSourceKind(StrEnum):
    ISSUER_PAGE = "issuer_page"
    UPSTREAM_DATASET = "upstream_dataset"
    PRESS_RELEASE = "press_release"
    USER_REPORT = "user_report"
    # Non-issuer pages that confirmed a detail the issuer page didn't render.
    REFERENCE_PAGE = "reference_page"


# ---- Auth ----
class UserStatus(StrEnum):
    ACTIVE = "active"
    DELETED_PENDING = "deleted_pending"


class SessionClientKind(StrEnum):
    WEB = "web"
    MOBILE = "mobile"


class TokenPurpose(StrEnum):
    VERIFY_EMAIL = "verify_email"
    RESET_PASSWORD = "reset_password"  # noqa: S105 - a purpose label, not a password
    CHANGE_EMAIL = "change_email"
    # Short-lived "password was right, now enter your 2FA code" state between login steps.
    MFA_LOGIN = "mfa_login"


# ---- User data ----
class UserCardStatus(StrEnum):
    OPEN = "open"
    CLOSED = "closed"
    PRODUCT_CHANGED = "product_changed"


class CategorySource(StrEnum):
    MERCHANT = "merchant"
    USER = "user"
    IMPORT_RULE = "import_rule"


class TransactionSource(StrEnum):
    MANUAL = "manual"
    RECURRING = "recurring"
    CSV = "csv"
    RECEIPT = "receipt"
    QUICK_ADD = "quick_add"


class RecurringFrequency(StrEnum):
    WEEKLY = "weekly"
    BIWEEKLY = "biweekly"
    MONTHLY = "monthly"
    QUARTERLY = "quarterly"
    ANNUALLY = "annually"


class BonusTrackerStatus(StrEnum):
    IN_PROGRESS = "in_progress"
    MET = "met"
    MISSED = "missed"


class ScoreRange(StrEnum):
    """Credit score is only ever stored as a range (ground rule 2)."""

    BELOW_580 = "<580"
    R580_669 = "580-669"
    R670_739 = "670-739"
    R740_799 = "740-799"
    R800_PLUS = "800+"
    UNKNOWN = "unknown"


class LoanType(StrEnum):
    MORTGAGE = "mortgage"
    AUTO = "auto"
    OTHER = "other"


class ApplicationResult(StrEnum):
    APPROVED = "approved"
    DENIED = "denied"
    PENDING = "pending"


class PlannedCardStatus(StrEnum):
    PLANNED = "planned"
    APPLIED = "applied"
    SKIPPED = "skipped"


class ReportStatus(StrEnum):
    """Moderation state of a merchant or data report.

    For data reports the web app shows ACCEPTED as "Resolved" and REJECTED as "Dismissed".
    """

    OPEN = "open"
    ACCEPTED = "accepted"
    REJECTED = "rejected"


class Theme(StrEnum):
    SYSTEM = "system"
    LIGHT = "light"
    DARK = "dark"
