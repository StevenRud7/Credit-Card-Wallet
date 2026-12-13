"""All SQLAlchemy models. Importing this package registers every table on `Base.metadata`."""

from app.models.auth.credentials import (
    AuditEvent,
    AuthSession,
    Entitlement,
    MfaRecoveryCode,
    MfaTotp,
    OneTimeToken,
    PasswordCredential,
    UserEmail,
)
from app.models.auth.user import User
from app.models.catalog.awards import CardPointAward
from app.models.catalog.cards import (
    CapGroup,
    Card,
    CardCategoryExclusion,
    CardCredit,
    CardFee,
    ChoiceCategoryOption,
    EarnRule,
    PointPoolingRule,
    ProductChangePath,
    RotatingCalendar,
    SignupBonus,
    TransferPartner,
)
from app.models.catalog.merchants import Merchant, MerchantCardCoding
from app.models.catalog.meta import DataAttribution
from app.models.catalog.provenance import DataChangelog, DataSource, FieldProvenance
from app.models.catalog.reference import Category, Issuer, Network, RewardProgram
from app.models.catalog.rules import IssuerRule
from app.models.enums import UserStatus
from app.models.user.engagement import (
    Achievement,
    DataReport,
    MerchantReport,
    MonthlyReport,
    Notification,
    UserSettings,
)
from app.models.user.planning import ApplicationHistory, CreditProfile, PlannedCard
from app.models.user.spending import ImportBatch, QuickAddPreset, RecurringExpense, Transaction
from app.models.user.wallet import (
    ChoiceCategorySelection,
    CreditUsage,
    HouseholdMember,
    RotatingActivation,
    SignupBonusTracker,
    UserCard,
    UserEarnRule,
    UserHiddenEarnRule,
    UserProgramValuation,
    UserRotatingQuarter,
)

__all__ = [
    "Achievement",
    "ApplicationHistory",
    "AuditEvent",
    "AuthSession",
    "CapGroup",
    "Card",
    "CardCategoryExclusion",
    "CardCredit",
    "CardFee",
    "CardPointAward",
    "Category",
    "ChoiceCategoryOption",
    "ChoiceCategorySelection",
    "CreditProfile",
    "CreditUsage",
    "DataAttribution",
    "DataChangelog",
    "DataReport",
    "DataSource",
    "EarnRule",
    "Entitlement",
    "FieldProvenance",
    "HouseholdMember",
    "ImportBatch",
    "Issuer",
    "IssuerRule",
    "Merchant",
    "MerchantCardCoding",
    "MerchantReport",
    "MfaRecoveryCode",
    "MfaTotp",
    "MonthlyReport",
    "Network",
    "Notification",
    "OneTimeToken",
    "PasswordCredential",
    "PlannedCard",
    "PointPoolingRule",
    "ProductChangePath",
    "QuickAddPreset",
    "RecurringExpense",
    "RewardProgram",
    "RotatingActivation",
    "RotatingCalendar",
    "SignupBonus",
    "SignupBonusTracker",
    "Transaction",
    "TransferPartner",
    "User",
    "UserCard",
    "UserEarnRule",
    "UserEmail",
    "UserHiddenEarnRule",
    "UserProgramValuation",
    "UserRotatingQuarter",
    "UserSettings",
    "UserStatus",
]
