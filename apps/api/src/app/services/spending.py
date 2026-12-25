"""Spending rules: logging purchases and refunds, and quick-add (PROJECT_BRIEF.md 4.1).

A transaction is only date, merchant, amount, category and (optionally) which wallet card
paid. Refunds are stored as negative amounts so they reverse earnings. The category comes
from the merchant unless the user picks another one; free text never holds anything that
looks like a card or account number.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import and_, case, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Card,
    Category,
    HouseholdMember,
    Merchant,
    QuickAddPreset,
    Transaction,
    UserCard,
)
from app.models.enums import CategorySource, TransactionSource
from app.repositories.wallet import TransactionRepository, UserCardRepository
from app.security.redaction import contains_sensitive_number

FUTURE_TOLERANCE = timedelta(days=1)
SUGGESTION_WINDOW = timedelta(days=180)
MAX_QUICK_ADD = 8


class SpendingError(Exception):
    def __init__(self, status: int, detail: str) -> None:
        super().__init__(detail)
        self.status = status
        self.detail = detail


@dataclass(frozen=True, slots=True)
class CardInfo:
    user_card: UserCard
    card: Card


@dataclass(frozen=True, slots=True)
class TxRow:
    tx: Transaction
    category: Category
    merchant: Merchant | None
    card: CardInfo | None


@dataclass(frozen=True, slots=True)
class TxPage:
    rows: list[TxRow]
    total_count: int
    purchases_cents: int
    refunds_cents: int


@dataclass(frozen=True, slots=True)
class QuickAddRow:
    preset_id: UUID | None
    merchant_text: str
    merchant: Merchant | None
    category: Category
    card: CardInfo | None
    default_amount_cents: int | None
    suggested: bool


@dataclass(frozen=True, slots=True)
class TxFilters:
    date_from: date | None = None
    date_to: date | None = None
    user_card_id: UUID | None = None
    category: str | None = None
    query: str | None = None
    limit: int = 50
    offset: int = 0


def clean_text(value: str | None, field: str) -> str | None:
    if value is None:
        return None
    cleaned = " ".join(value.split())
    if contains_sensitive_number(cleaned):
        raise SpendingError(422, f"{field} can't contain card or account numbers.")
    return cleaned or None


def _today() -> date:
    return datetime.now(UTC).date()


class SpendingService:
    def __init__(self, session: AsyncSession, user_id: UUID) -> None:
        self.session = session
        self.user_id = user_id
        self.txs = TransactionRepository(session, user_id)
        self.cards = UserCardRepository(session, user_id)

    # ---- lookups ----

    async def resolve_merchant(
        self, slug: str | None, text: str | None
    ) -> tuple[Merchant | None, str]:
        name = clean_text(text, "Merchant")
        if slug:
            merchant = (
                await self.session.execute(select(Merchant).where(Merchant.slug == slug))
            ).scalar_one_or_none()
            if merchant is None:
                raise SpendingError(422, "Unknown merchant. Pick one from the list or type a name.")
            return merchant, name or merchant.name
        if not name:
            raise SpendingError(422, "Enter a merchant.")
        lowered = name.lower()
        # Link a typed name to the catalog when it matches a merchant's name or alias.
        candidates = (
            (
                await self.session.execute(
                    select(Merchant).where(
                        or_(
                            func.lower(Merchant.name) == lowered,
                            func.array_to_string(Merchant.aliases, "|").ilike(f"%{name}%"),
                        )
                    )
                )
            )
            .scalars()
            .all()
        )
        for m in candidates:
            if m.name.lower() == lowered or lowered in (a.lower() for a in m.aliases or []):
                # Show the catalog name ("costco" -> "Costco").
                return m, m.name
        return None, name

    async def resolve_category(
        self, slug: str | None, merchant: Merchant | None
    ) -> tuple[Category, CategorySource]:
        if slug:
            category = (
                await self.session.execute(select(Category).where(Category.slug == slug))
            ).scalar_one_or_none()
            if category is None:
                raise SpendingError(422, "Unknown category.")
            same = merchant is not None and merchant.default_category_id == category.id
            return category, CategorySource.MERCHANT if same else CategorySource.USER
        if merchant is None:
            raise SpendingError(422, "Pick a category: we don't know this merchant yet.")
        category = await self.session.get(Category, merchant.default_category_id)
        if category is None:  # pragma: no cover - FK guarantees it
            raise SpendingError(422, "Unknown category.")
        return category, CategorySource.MERCHANT

    async def resolve_card(self, user_card_id: UUID | None, on: date | None) -> UserCard | None:
        if user_card_id is None:
            return None
        user_card = await self.cards.get(user_card_id)
        if user_card is None:
            raise SpendingError(422, "That card isn't in your wallet.")
        if on is not None and (
            on < user_card.opened_on
            or (user_card.closed_on is not None and on > user_card.closed_on)
        ):
            raise SpendingError(
                422, "That card wasn't open on this date. Check the date or the card."
            )
        return user_card

    async def primary_member(self) -> UUID:
        member = (
            await self.session.execute(
                select(HouseholdMember.id).where(
                    HouseholdMember.user_id == self.user_id, HouseholdMember.is_primary.is_(True)
                )
            )
        ).scalar_one_or_none()
        if member is None:
            raise SpendingError(409, "Your account has no household member yet.")
        return member

    @staticmethod
    def _check_date(on: date) -> None:
        if on > _today() + FUTURE_TOLERANCE:
            raise SpendingError(422, "The date can't be in the future.")
        if on.year < 2000:
            raise SpendingError(422, "That date is too far in the past.")

    # ---- transactions ----

    async def add(self, data: dict[str, Any]) -> TxRow:
        self._check_date(data["occurred_on"])
        merchant, merchant_text = await self.resolve_merchant(
            data.get("merchant_slug"), data.get("merchant_text")
        )
        category, category_source = await self.resolve_category(data.get("category_slug"), merchant)
        user_card = await self.resolve_card(data.get("user_card_id"), data["occurred_on"])
        sign = -1 if data.get("kind") == "refund" else 1
        tx = await self.txs.add(
            Transaction(
                member_id=user_card.member_id if user_card else await self.primary_member(),
                user_card_id=user_card.id if user_card else None,
                occurred_on=data["occurred_on"],
                amount_cents=sign * data["amount_cents"],
                merchant_id=merchant.id if merchant else None,
                merchant_text=merchant_text,
                category_id=category.id,
                category_source=category_source,
                source=TransactionSource(data.get("source") or "manual"),
                note=clean_text(data.get("note"), "Note"),
                via_portal=bool(data.get("via_portal")),
                paid_with_apple_pay=data.get("paid_with_apple_pay"),
            )
        )
        await self.session.commit()
        return await self.get(tx.id)

    async def update(self, tx_id: UUID, changes: dict[str, Any]) -> TxRow:
        tx = await self.txs.get(tx_id)
        if tx is None:
            raise SpendingError(404, "Transaction not found.")
        on = changes.get("occurred_on") or tx.occurred_on
        self._check_date(on)
        if "merchant_slug" in changes or "merchant_text" in changes:
            merchant, text = await self.resolve_merchant(
                changes.get("merchant_slug"), changes.get("merchant_text")
            )
            tx.merchant_id = merchant.id if merchant else None
            tx.merchant_text = text
            if "category_slug" not in changes:
                # A new merchant brings its own category unless the user chose one.
                changes["category_slug"] = None
        merchant = await self.session.get(Merchant, tx.merchant_id) if tx.merchant_id else None
        if "category_slug" in changes:
            category, source = await self.resolve_category(changes["category_slug"], merchant)
            tx.category_id, tx.category_source = category.id, source
        card_id = changes.get("user_card_id", tx.user_card_id)
        user_card = await self.resolve_card(card_id, on)
        tx.user_card_id = user_card.id if user_card else None
        if user_card:
            tx.member_id = user_card.member_id
        tx.occurred_on = on
        amount = changes.get("amount_cents") or abs(tx.amount_cents)
        kind = changes.get("kind") or ("refund" if tx.amount_cents < 0 else "purchase")
        tx.amount_cents = -amount if kind == "refund" else amount
        if "note" in changes:
            tx.note = clean_text(changes["note"], "Note")
        if changes.get("via_portal") is not None:
            tx.via_portal = changes["via_portal"]
        if "paid_with_apple_pay" in changes:
            tx.paid_with_apple_pay = changes["paid_with_apple_pay"]
        await self.session.commit()
        return await self.get(tx.id)

    async def remove(self, tx_id: UUID) -> None:
        if not await self.txs.delete(tx_id):
            raise SpendingError(404, "Transaction not found.")
        await self.session.commit()

    async def get(self, tx_id: UUID) -> TxRow:
        page = await self._query(TxFilters(limit=1), only=tx_id)
        if not page.rows:
            raise SpendingError(404, "Transaction not found.")
        return page.rows[0]

    async def list_page(self, filters: TxFilters) -> TxPage:
        return await self._query(filters)

    def _where(self, f: TxFilters, only: UUID | None) -> list[Any]:
        conds: list[Any] = [Transaction.user_id == self.user_id]
        if only is not None:
            conds.append(Transaction.id == only)
        if f.date_from:
            conds.append(Transaction.occurred_on >= f.date_from)
        if f.date_to:
            conds.append(Transaction.occurred_on <= f.date_to)
        if f.user_card_id:
            conds.append(Transaction.user_card_id == f.user_card_id)
        if f.category:
            conds.append(Category.slug == f.category)
        if f.query:
            conds.append(Transaction.merchant_text.ilike(f"%{f.query.strip()}%"))
        return conds

    async def _query(self, f: TxFilters, only: UUID | None = None) -> TxPage:
        conds = self._where(f, only)
        totals = (
            await self.session.execute(
                select(
                    func.count(),
                    func.coalesce(
                        func.sum(
                            case((Transaction.amount_cents > 0, Transaction.amount_cents), else_=0)
                        ),
                        0,
                    ),
                    func.coalesce(
                        func.sum(
                            case((Transaction.amount_cents < 0, -Transaction.amount_cents), else_=0)
                        ),
                        0,
                    ),
                )
                .select_from(Transaction)
                .join(Category, Transaction.category_id == Category.id)
                .where(*conds)
            )
        ).one()
        stmt = (
            select(Transaction, Category, Merchant, UserCard, Card)
            .join(Category, Transaction.category_id == Category.id)
            .outerjoin(Merchant, Transaction.merchant_id == Merchant.id)
            .outerjoin(
                UserCard,
                and_(UserCard.id == Transaction.user_card_id, UserCard.user_id == self.user_id),
            )
            .outerjoin(Card, UserCard.card_id == Card.id)
            .where(*conds)
            .order_by(Transaction.occurred_on.desc(), Transaction.created_at.desc())
            .limit(f.limit)
            .offset(f.offset)
        )
        rows = [
            TxRow(
                tx,
                category,
                merchant,
                CardInfo(uc, card) if uc is not None and card is not None else None,
            )
            for tx, category, merchant, uc, card in await self.session.execute(stmt)
        ]
        count, purchases, refunds = totals
        return TxPage(rows, int(count), int(purchases), int(refunds))

    # ---- quick-add ----

    async def quick_add(self) -> list[QuickAddRow]:
        """Saved presets first, then the most frequent recent merchants as suggestions."""
        presets = (
            await self.session.execute(
                select(QuickAddPreset, Category, Merchant, UserCard, Card)
                .join(Category, QuickAddPreset.category_id == Category.id)
                .outerjoin(Merchant, QuickAddPreset.merchant_id == Merchant.id)
                .outerjoin(
                    UserCard,
                    and_(
                        UserCard.id == QuickAddPreset.default_user_card_id,
                        UserCard.user_id == self.user_id,
                    ),
                )
                .outerjoin(Card, UserCard.card_id == Card.id)
                .where(QuickAddPreset.user_id == self.user_id)
                .order_by(QuickAddPreset.created_at)
            )
        ).all()
        out = [
            QuickAddRow(
                p.id,
                p.merchant_text,
                m,
                c,
                CardInfo(uc, card) if uc and card else None,
                p.default_amount_cents,
                False,
            )
            for p, c, m, uc, card in presets
        ]
        taken = {r.merchant_text.lower() for r in out}
        frequent = (
            await self.session.execute(
                select(
                    Transaction.merchant_text,
                    Transaction.merchant_id,
                    Transaction.category_id,
                    func.count().label("n"),
                    func.max(Transaction.occurred_on).label("last"),
                )
                .where(
                    Transaction.user_id == self.user_id,
                    Transaction.amount_cents > 0,
                    Transaction.occurred_on >= _today() - SUGGESTION_WINDOW,
                )
                .group_by(
                    Transaction.merchant_text, Transaction.merchant_id, Transaction.category_id
                )
                .order_by(func.count().desc(), func.max(Transaction.occurred_on).desc())
                .limit(MAX_QUICK_ADD * 2)
            )
        ).all()
        for text, merchant_id, category_id, count, _last in frequent:
            if len(out) >= MAX_QUICK_ADD or count < 2 or text.lower() in taken:
                continue
            category = await self.session.get(Category, category_id)
            merchant = await self.session.get(Merchant, merchant_id) if merchant_id else None
            if category is None:
                continue
            taken.add(text.lower())
            out.append(QuickAddRow(None, text, merchant, category, None, None, True))
        return out

    async def save_quick_add(self, data: dict[str, Any]) -> None:
        merchant, text = await self.resolve_merchant(
            data.get("merchant_slug"), data.get("merchant_text")
        )
        category, _ = await self.resolve_category(data.get("category_slug"), merchant)
        user_card = await self.resolve_card(data.get("user_card_id"), None)
        existing = (
            await self.session.execute(
                select(func.count())
                .select_from(QuickAddPreset)
                .where(QuickAddPreset.user_id == self.user_id)
            )
        ).scalar_one()
        if existing >= MAX_QUICK_ADD:
            raise SpendingError(409, f"You can save up to {MAX_QUICK_ADD} quick-add buttons.")
        self.session.add(
            QuickAddPreset(
                user_id=self.user_id,
                merchant_id=merchant.id if merchant else None,
                merchant_text=text,
                category_id=category.id,
                default_user_card_id=user_card.id if user_card else None,
                default_amount_cents=data.get("default_amount_cents"),
            )
        )
        await self.session.commit()

    async def delete_quick_add(self, preset_id: UUID) -> None:
        preset = (
            await self.session.execute(
                select(QuickAddPreset).where(
                    QuickAddPreset.user_id == self.user_id, QuickAddPreset.id == preset_id
                )
            )
        ).scalar_one_or_none()
        if preset is None:
            raise SpendingError(404, "Quick-add button not found.")
        await self.session.delete(preset)
        await self.session.commit()
