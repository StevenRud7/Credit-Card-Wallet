"""CSV import of normalized rows: preview, commit as a batch, undo (PROJECT_BRIEF.md 4.1).

The browser parses the file and sends only normalized rows (date, signed amount or a
kind, merchant text, optional category / wallet card / note). Nothing else is accepted:
- text holding anything shaped like a card or account number is refused (12-19 digit
  runs, and masked numbers such as "XXXX1234" or "****1234");
- at most MAX_IMPORT_ROWS rows per request (the request body limit applies too).

Preview (no writes)
  Each row is validated like a manual entry (date not in the future, card open that
  day, category known). Categories auto-fill from the merchant catalog: an exact name or
  alias match links the merchant; otherwise a catalog merchant name found inside the
  description (e.g. "COSTCO WHSE #123") links it and its category (`import_rule`).
  Likely duplicates: the same date, amount, merchant text (case and spacing ignored)
  and card as a transaction already logged ("existing") or an earlier row ("in_file").

Commit
  Every row must be valid; duplicates are imported if sent (the preview lets you drop
  them). One `import_batches` row records the count and an optional label; the file
  itself is never stored. Undo deletes the batch and every transaction it created.
"""

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import date
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Card, Category, ImportBatch, Merchant, Transaction, UserCard
from app.models.enums import CategorySource, TransactionSource
from app.repositories.trackers import ImportBatchRepository
from app.security.redaction import contains_sensitive_number
from app.services.spending import CardInfo, SpendingError, SpendingService

MAX_IMPORT_ROWS = 1000
MAX_BATCHES_LISTED = 20
# Masked card numbers: 2+ mask characters, optional separators, then 4 digits.
_MASKED = re.compile(r"(?<![A-Za-z0-9])(?:[*xX•#]{2,}[ -]?){1,4}\d{4}(?!\d)")
# A merchant name found inside a description must be at least this long to count.
MIN_CONTAINED_NAME = 4


def looks_like_account_number(text: str) -> bool:
    """A 12-19 digit run (spaced or dashed), or a masked card number like XXXX1234."""
    return contains_sensitive_number(text) or _MASKED.search(text) is not None


def _norm(text: str) -> str:
    return " ".join(text.lower().split())


@dataclass(frozen=True, slots=True)
class MerchantIndex:
    """Catalog merchants by lowercase name / alias, plus names to look for inside text."""

    exact: dict[str, Merchant]
    contained: list[tuple[re.Pattern[str], Merchant]]

    @classmethod
    def build(cls, merchants: Sequence[Merchant]) -> MerchantIndex:
        exact: dict[str, Merchant] = {}
        named: list[tuple[str, Merchant]] = []
        for m in merchants:
            for name in [m.name, *(m.aliases or [])]:
                key = _norm(name)
                exact.setdefault(key, m)
                if len(key) >= MIN_CONTAINED_NAME:
                    named.append((key, m))
        # Longest names first: "whole foods market" before "whole foods".
        named.sort(key=lambda p: -len(p[0]))
        contained = [(re.compile(rf"(?<![a-z0-9]){re.escape(n)}(?![a-z0-9])"), m) for n, m in named]
        return cls(exact, contained)

    def match(self, text: str) -> tuple[Merchant | None, bool]:
        """(merchant, exact?) for a description."""
        key = _norm(text)
        if key in self.exact:
            return self.exact[key], True
        for pattern, merchant in self.contained:
            if pattern.search(key):
                return merchant, False
        return None, False


@dataclass(slots=True)
class PreviewRow:
    index: int
    occurred_on: date
    amount_cents: int  # signed
    merchant_text: str
    merchant: Merchant | None
    category: Category | None
    category_source: CategorySource | None
    card: CardInfo | None
    note: str | None
    errors: list[str] = field(default_factory=list)
    duplicate: str | None = None
    duplicate_of_row: int | None = None


@dataclass(frozen=True, slots=True)
class Preview:
    rows: list[PreviewRow]

    @property
    def error_count(self) -> int:
        return sum(1 for r in self.rows if r.errors)

    @property
    def duplicate_count(self) -> int:
        return sum(1 for r in self.rows if r.duplicate)


@dataclass(frozen=True, slots=True)
class BatchRow:
    batch: ImportBatch
    remaining: int


class RowsInvalidError(SpendingError):
    """A commit with invalid rows (422), carrying each bad row's errors."""

    def __init__(self, rows: list[PreviewRow]) -> None:
        super().__init__(422, f"{len(rows)} row(s) need fixing before importing.")
        self.rows = rows


def _dup_key(on: date, amount: int, merchant_text: str, card_id: UUID | None) -> tuple[Any, ...]:
    return (on, amount, _norm(merchant_text), card_id)


def _signed_amount(raw: dict[str, Any]) -> int:
    """Negative = refund; a `kind` column, when given, decides the sign."""
    amount = int(raw["amount_cents"])
    if raw.get("kind") == "refund":
        return -abs(amount)
    if raw.get("kind") == "purchase":
        return abs(amount)
    return amount


@dataclass(frozen=True, slots=True)
class _Lookups:
    merchants: MerchantIndex
    # By lowercase slug and by normalized name.
    categories: dict[str, Category]
    categories_by_id: dict[UUID, Category]
    cards: dict[UUID, CardInfo]

    def category(
        self, wanted: str | None, merchant: Merchant | None, exact: bool
    ) -> tuple[Category | None, CategorySource | None, str | None]:
        """(category, source, error) from the file's category or the merchant."""
        if wanted and wanted.strip():
            category = self.categories.get(wanted.strip().lower()) or self.categories.get(
                _norm(wanted)
            )
            if category is None:
                return None, None, "Unknown category: pick one."
            same = merchant is not None and merchant.default_category_id == category.id
            return category, CategorySource.MERCHANT if same else CategorySource.USER, None
        if merchant is not None:
            source = CategorySource.MERCHANT if exact else CategorySource.IMPORT_RULE
            return self.categories_by_id.get(merchant.default_category_id), source, None
        return None, None, "Pick a category: we don't know this merchant."

    def card(self, card_id: UUID | None, on: date) -> tuple[CardInfo | None, str | None]:
        if card_id is None:
            return None, None
        card = self.cards.get(card_id)
        if card is None:
            return None, "That card isn't in your wallet."
        uc = card.user_card
        if on < uc.opened_on or (uc.closed_on is not None and on > uc.closed_on):
            return card, "That card wasn't open on this date."
        return card, None


class ImportService:
    def __init__(self, session: AsyncSession, user_id: UUID) -> None:
        self.session = session
        self.user_id = user_id
        self.spending = SpendingService(session, user_id)
        self.batches = ImportBatchRepository(session, user_id)

    async def _categories(self) -> tuple[dict[str, Category], dict[UUID, Category]]:
        """Categories by lowercase slug and name, and by id."""
        by_key: dict[str, Category] = {}
        by_id: dict[UUID, Category] = {}
        for c in (await self.session.execute(select(Category))).scalars():
            by_id[c.id] = c
            by_key.setdefault(c.slug.lower(), c)
            by_key.setdefault(_norm(c.name), c)
        return by_key, by_id

    async def _cards(self) -> dict[UUID, CardInfo]:
        rows = await self.session.execute(
            select(UserCard, Card)
            .join(Card, UserCard.card_id == Card.id)
            .where(UserCard.user_id == self.user_id)
        )
        return {uc.id: CardInfo(uc, card) for uc, card in rows.all()}

    async def _existing_keys(self, rows: Sequence[PreviewRow]) -> set[tuple[Any, ...]]:
        dates = [r.occurred_on for r in rows]
        if not dates:
            return set()
        found = await self.session.execute(
            select(
                Transaction.occurred_on,
                Transaction.amount_cents,
                Transaction.merchant_text,
                Transaction.user_card_id,
            ).where(
                Transaction.user_id == self.user_id,
                Transaction.occurred_on >= min(dates),
                Transaction.occurred_on <= max(dates),
            )
        )
        return {_dup_key(*row) for row in found.all()}

    async def preview(self, rows: Sequence[dict[str, Any]]) -> Preview:
        categories, categories_by_id = await self._categories()
        lookups = _Lookups(
            merchants=MerchantIndex.build(
                (await self.session.execute(select(Merchant))).scalars().all()
            ),
            categories=categories,
            categories_by_id=categories_by_id,
            cards=await self._cards(),
        )
        out = [self._row(i, raw, lookups) for i, raw in enumerate(rows)]

        existing = await self._existing_keys(out)
        seen: dict[tuple[Any, ...], int] = {}
        for r in out:
            key = _dup_key(
                r.occurred_on,
                r.amount_cents,
                r.merchant_text,
                r.card.user_card.id if r.card else None,
            )
            if key in existing:
                r.duplicate = "existing"
            elif key in seen:
                r.duplicate, r.duplicate_of_row = "in_file", seen[key]
            seen.setdefault(key, r.index)
        return Preview(out)

    def _row(self, index: int, raw: dict[str, Any], lookups: _Lookups) -> PreviewRow:
        errors: list[str] = []
        on: date = raw["occurred_on"]
        try:
            SpendingService._check_date(on)
        except SpendingError as exc:
            errors.append(exc.detail)

        amount = _signed_amount(raw)
        if amount == 0:
            errors.append("The amount can't be zero.")

        text = " ".join(str(raw["merchant_text"]).split())
        if not text:
            errors.append("Enter a merchant.")
        merchant, exact = lookups.merchants.match(text) if text else (None, False)
        if merchant is not None and exact:
            text = merchant.name  # show the catalog name ("costco" -> "Costco")

        category, source, problem = lookups.category(raw.get("category"), merchant, exact)
        if problem:
            errors.append(problem)
        card, problem = lookups.card(raw.get("user_card_id"), on)
        if problem:
            errors.append(problem)

        note = " ".join(str(raw["note"]).split()) if raw.get("note") else None
        return PreviewRow(
            index=index,
            occurred_on=on,
            amount_cents=amount,
            merchant_text=text,
            merchant=merchant,
            category=category,
            category_source=source,
            card=card,
            note=note or None,
            errors=errors,
        )

    async def commit(self, rows: Sequence[dict[str, Any]], source_label: str | None) -> BatchRow:
        preview = await self.preview(rows)
        bad = [r for r in preview.rows if r.errors]
        if bad:
            raise RowsInvalidError(bad)
        member = await self.spending.primary_member()
        label = " ".join(source_label.split()) if source_label else None
        batch = await self.batches.add(ImportBatch(row_count=len(preview.rows), source_label=label))
        for r in preview.rows:
            if r.category is None or r.category_source is None:  # pragma: no cover - errors
                raise RowsInvalidError([r])
            self.session.add(
                Transaction(
                    user_id=self.user_id,
                    member_id=r.card.user_card.member_id if r.card else member,
                    user_card_id=r.card.user_card.id if r.card else None,
                    occurred_on=r.occurred_on,
                    amount_cents=r.amount_cents,
                    merchant_id=r.merchant.id if r.merchant else None,
                    merchant_text=r.merchant_text,
                    category_id=r.category.id,
                    category_source=r.category_source,
                    source=TransactionSource.CSV,
                    import_batch_id=batch.id,
                    note=r.note,
                )
            )
        await self.session.commit()
        await self.session.refresh(batch)  # created_at is set by the database
        return BatchRow(batch, len(preview.rows))

    async def list_batches(self) -> list[BatchRow]:
        return [BatchRow(b, n) for b, n in await self.batches.recent(MAX_BATCHES_LISTED)]

    async def undo(self, batch_id: UUID) -> int:
        removed = await self.batches.remove_with_transactions(batch_id)
        if removed is None:
            raise SpendingError(404, "Import not found.")
        await self.session.commit()
        return removed
