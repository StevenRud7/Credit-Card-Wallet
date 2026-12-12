"""Read-only access to the card catalog (not user-owned)."""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import date
from typing import Any
from uuid import UUID

from sqlalchemy import ColumnElement, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    CapGroup,
    Card,
    CardCredit,
    CardFee,
    Category,
    EarnRule,
    Issuer,
    Merchant,
    Network,
    RewardProgram,
    RotatingCalendar,
    SignupBonus,
)
from app.models.enums import DataStatus


def in_force(model: Any, on: date) -> ColumnElement[bool]:
    """Rows whose [valid_from, valid_to) window contains `on`."""
    window: ColumnElement[bool] = (model.valid_from <= on) & or_(
        model.valid_to.is_(None), model.valid_to > on
    )
    return window


@dataclass
class EarnRow:
    rule: EarnRule
    category: str | None
    merchant: str | None
    cap: CapGroup | None


@dataclass
class CatalogCardRow:
    card: Card
    issuer: Issuer
    network: Network
    program: RewardProgram
    fee: CardFee | None = None
    earn: list[EarnRow] = field(default_factory=list)
    credits: list[CardCredit] = field(default_factory=list)
    bonus: SignupBonus | None = None
    rotating: RotatingRow | None = None


@dataclass
class RotatingRow:
    year: int
    quarter: int
    categories: list[str]
    merchants: list[str]
    activation_start: date | None
    activation_deadline: date | None


class CatalogRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def verified_cards(self, on: date) -> Sequence[CatalogCardRow]:
        """Verified cards with the terms in force on `on`."""
        result = await self.session.execute(
            select(Card, Issuer, Network, RewardProgram)
            .join(Issuer, Card.issuer_id == Issuer.id)
            .join(Network, Card.network_id == Network.id)
            .join(RewardProgram, Card.program_id == RewardProgram.id)
            .where(Card.data_status == DataStatus.VERIFIED)
            .order_by(Issuer.name, Card.name)
        )
        rows = {
            card.id: CatalogCardRow(card, issuer, network, program)
            for card, issuer, network, program in result
        }
        if not rows:
            return []
        ids = list(rows)

        for fee in await self._scalars(CardFee, ids, on):
            rows[fee.card_id].fee = fee
        for bonus in await self._scalars(SignupBonus, ids, on):
            rows[bonus.card_id].bonus = bonus
        credits = await self._scalars(CardCredit, ids, on, CardCredit.amount_cents.desc())
        for credit in credits:
            rows[credit.card_id].credits.append(credit)

        earn = await self.session.execute(
            select(EarnRule, Category.name, Merchant.name, CapGroup)
            .outerjoin(Category, EarnRule.category_id == Category.id)
            .outerjoin(Merchant, EarnRule.merchant_id == Merchant.id)
            .outerjoin(CapGroup, EarnRule.cap_group_id == CapGroup.id)
            .where(EarnRule.card_id.in_(ids), in_force(EarnRule, on))
            .order_by(EarnRule.multiplier.desc(), Category.name, Merchant.name)
        )
        by_card: dict[UUID, list[EarnRow]] = defaultdict(list)
        for rule, category, merchant, cap in earn:
            by_card[rule.card_id].append(EarnRow(rule, category, merchant, cap))
        for card_id, earn_rows in by_card.items():
            rows[card_id].earn = earn_rows
        await self._rotating(rows, on)
        return list(rows.values())

    async def _rotating(self, rows: dict[UUID, CatalogCardRow], on: date) -> None:
        """Attach this quarter's rotating categories (with names) to each card."""
        quarter = (on.month - 1) // 3 + 1
        result = await self.session.execute(
            select(RotatingCalendar).where(
                RotatingCalendar.card_id.in_(list(rows)),
                RotatingCalendar.year == on.year,
                RotatingCalendar.quarter == quarter,
            )
        )
        calendars = result.scalars().all()
        cats = await self._names(Category, {c for cal in calendars for c in cal.category_ids})
        merchants = await self._names(Merchant, {m for cal in calendars for m in cal.merchant_ids})
        for cal in calendars:
            rows[cal.card_id].rotating = RotatingRow(
                year=cal.year,
                quarter=cal.quarter,
                categories=[cats[c] for c in cal.category_ids if c in cats],
                merchants=[merchants[m] for m in cal.merchant_ids if m in merchants],
                activation_start=cal.activation_start,
                activation_deadline=cal.activation_deadline,
            )

    async def _names(
        self, model: type[Category] | type[Merchant], ids: set[UUID]
    ) -> dict[UUID, str]:
        if not ids:
            return {}
        result = await self.session.execute(select(model.id, model.name).where(model.id.in_(ids)))
        return {row_id: name for row_id, name in result}

    async def _scalars[T](
        self, model: type[T], ids: list[UUID], on: date, *order_by: Any
    ) -> Sequence[T]:
        m: Any = model
        result = await self.session.execute(
            select(model).where(m.card_id.in_(ids), in_force(m, on)).order_by(*order_by)
        )
        return result.scalars().all()
