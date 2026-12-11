"""Issuer application rules as DATA (PROJECT_BRIEF.md Section 7.5).

The planner evaluates these through a registry of rule-type evaluators; issuer logic is
never hard-coded.
"""

from __future__ import annotations

from datetime import date
from typing import Any
from uuid import UUID

from sqlalchemy import ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.db.mixins import TimestampMixin, UUIDPrimaryKeyMixin
from app.db.types import str_enum, uuid_array
from app.models.enums import DataStatus, IssuerRuleType, RuleConfidence


class IssuerRule(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "issuer_rules"

    slug: Mapped[str] = mapped_column(String(100), unique=True)
    issuer_id: Mapped[UUID] = mapped_column(
        ForeignKey("issuers.id", ondelete="RESTRICT"), index=True
    )
    name: Mapped[str] = mapped_column(String(200))
    rule_type: Mapped[IssuerRuleType] = mapped_column(str_enum(IssuerRuleType))
    # Rule-type specific parameters, e.g. {"max_accounts": 5, "window_months": 24}.
    params: Mapped[dict[str, Any]] = mapped_column(default=dict)
    # Which cards/families it applies to, e.g. {"all_issuer_cards": true} or {"card_slugs": [...]}.
    scope: Mapped[dict[str, Any]] = mapped_column(default=dict)
    confidence: Mapped[RuleConfidence] = mapped_column(str_enum(RuleConfidence))
    source_ids: Mapped[list[UUID]] = mapped_column(uuid_array(), default=list)
    last_reviewed_on: Mapped[date | None]
    explanation: Mapped[str] = mapped_column(Text)
    data_status: Mapped[DataStatus] = mapped_column(
        str_enum(DataStatus), default=DataStatus.NEEDS_REVIEW
    )
