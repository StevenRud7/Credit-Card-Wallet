"""Community reports from signed-in users (PROJECT_BRIEF.md 4.2, 4.6).

- Merchant coding reports: "a purchase at <merchant> coded as <category> on my <card>".
  The card must be in the reporter's own wallet. One OPEN report per user, merchant and
  card: reporting again updates it, so repeats are idempotent.
- Data reports: "this card's (or merchant's) data looks outdated or incorrect".

Free text is length-limited, stripped of control characters, and rejected if it looks like
a card or account number. It is stored as plain text and never rendered as HTML.
Both kinds land in the admin moderation queues (`app.services.moderation`).
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from urllib.parse import urlsplit
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Card, Category, DataReport, Merchant, MerchantReport
from app.repositories.reports import DataReportRepository, MerchantReportRepository
from app.repositories.wallet import UserCardRepository
from app.security.redaction import contains_sensitive_number

EARLIEST_PURCHASE = date(2000, 1, 1)
MAX_MULTIPLIER = Decimal(100)


class ReportError(Exception):
    def __init__(self, status: int, detail: str) -> None:
        super().__init__(detail)
        self.status = status
        self.detail = detail


_WHITESPACE_RUN = re.compile(r"[ \t]+")
# Control, format (e.g. bidi overrides), surrogate, private-use and unassigned characters.
_DROPPED_CATEGORIES = frozenset({"Cc", "Cf", "Cs", "Co", "Cn"})


def clean_text(value: str | None, label: str, *, multiline: bool = True) -> str | None:
    """Trim, drop control characters, and refuse card/account-number-like digit runs."""
    if value is None:
        return None
    kept: list[str] = []
    for ch in unicodedata.normalize("NFC", value):
        if ch == "\n":
            kept.append("\n" if multiline else " ")
        elif ch == "\t":
            kept.append(" ")
        elif unicodedata.category(ch) not in _DROPPED_CATEGORIES:
            kept.append(ch)
    cleaned = _WHITESPACE_RUN.sub(" ", "".join(kept)).strip()
    if contains_sensitive_number(cleaned):
        raise ReportError(
            422, f"{label} can't contain card or account numbers. Please remove the digits."
        )
    return cleaned or None


def check_source_url(value: str | None) -> str | None:
    """Plain http(s) links only: no other schemes, no credentials, no spaces."""
    if value is None or not value.strip():
        return None
    url = value.strip()
    parts = urlsplit(url)
    if (
        parts.scheme.lower() not in ("http", "https")
        or not parts.hostname
        or parts.username is not None
        or parts.password is not None
        or any(ch.isspace() for ch in url)
    ):
        raise ReportError(422, "The source link must be a web address starting with https://.")
    if contains_sensitive_number(url):
        raise ReportError(422, "The source link can't contain card or account numbers.")
    return url


def check_purchase_date(on: date | None, today: date) -> date | None:
    if on is None:
        return None
    if on > today + timedelta(days=1):
        raise ReportError(422, "The purchase date can't be in the future.")
    if on < EARLIEST_PURCHASE:
        raise ReportError(422, "The purchase date is too far in the past.")
    return on


def parse_multiplier(value: str | None) -> Decimal | None:
    if value is None:
        return None
    multiplier = Decimal(value)
    if multiplier <= 0 or multiplier > MAX_MULTIPLIER:
        raise ReportError(422, "The rate you earned must be between 0 and 100.")
    return multiplier


@dataclass(frozen=True, slots=True)
class MerchantReportView:
    report: MerchantReport
    merchant: Merchant
    card: Card
    category: Category | None
    updated_existing: bool


@dataclass(frozen=True, slots=True)
class DataReportView:
    report: DataReport
    entity_type: str
    slug: str
    name: str


class ReportService:
    def __init__(self, session: AsyncSession, user_id: UUID) -> None:
        self.session = session
        self.user_id = user_id
        self.merchant_reports = MerchantReportRepository(session, user_id)
        self.data_reports = DataReportRepository(session, user_id)

    async def _by_slug[T: (Card, Merchant, Category)](self, model: type[T], slug: str) -> T | None:
        result = await self.session.execute(select(model).where(model.slug == slug))
        row: T | None = result.scalar_one_or_none()
        return row

    async def report_merchant_coding(
        self,
        *,
        merchant_slug: str,
        user_card_id: UUID,
        observed_category: str,
        observed_multiplier: str | None,
        occurred_on: date | None,
        note: str | None,
        today: date | None = None,
    ) -> MerchantReportView:
        today = today or datetime.now(UTC).date()
        user_card = await UserCardRepository(self.session, self.user_id).get(user_card_id)
        if user_card is None:
            raise ReportError(404, "That card isn't in your wallet.")
        merchant = await self._by_slug(Merchant, merchant_slug)
        if merchant is None:
            raise ReportError(422, "Choose a merchant from the list.")
        category = await self._by_slug(Category, observed_category)
        if category is None:
            raise ReportError(422, "Choose a category from the list.")
        card = await self.session.get(Card, user_card.card_id)
        if card is None:  # pragma: no cover - FK guarantees it
            raise ReportError(404, "That card isn't in your wallet.")
        values = {
            "merchant_text": merchant.name,
            "observed_category_id": category.id,
            "observed_multiplier": parse_multiplier(observed_multiplier),
            "occurred_on": check_purchase_date(occurred_on, today),
            "note": clean_text(note, "The note"),
        }

        existing = await self.merchant_reports.open_for(merchant.id, card.id)
        if existing is None:
            try:
                report = await self.merchant_reports.add(
                    MerchantReport(merchant_id=merchant.id, card_id=card.id, **values)
                )
                await self.session.commit()
                return MerchantReportView(report, merchant, card, category, False)
            except IntegrityError:
                # A concurrent identical report won the race: update that one instead.
                await self.session.rollback()
                for obj in (merchant, card, category):
                    await self.session.refresh(obj)
                existing = await self.merchant_reports.open_for(merchant.id, card.id)
                if existing is None:  # pragma: no cover - defensive
                    raise
        for key, value in values.items():
            setattr(existing, key, value)
        await self.session.commit()
        await self.session.refresh(existing)
        return MerchantReportView(existing, merchant, card, category, True)

    async def report_data(
        self,
        *,
        entity_type: str,
        entity_slug: str,
        field: str | None,
        message: str,
        suggested_value: str | None,
        source_url: str | None,
    ) -> DataReportView:
        card: Card | None = None
        merchant: Merchant | None = None
        if entity_type == "card":
            card = await self._by_slug(Card, entity_slug)
            target: Card | Merchant | None = card
        else:
            merchant = await self._by_slug(Merchant, entity_slug)
            target = merchant
        if target is None:
            raise ReportError(404, f"No {entity_type} with that name.")
        text = clean_text(message, "The message")
        if text is None:
            raise ReportError(422, "Tell us what looks wrong.")
        report = await self.data_reports.add(
            DataReport(
                card_id=card.id if card else None,
                merchant_id=merchant.id if merchant else None,
                field=clean_text(field, "The field", multiline=False),
                description=text,
                suggested_value=clean_text(suggested_value, "The suggested value"),
                source_url=check_source_url(source_url),
            )
        )
        await self.session.commit()
        return DataReportView(report, entity_type, target.slug, target.name)
