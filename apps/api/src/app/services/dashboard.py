"""Rewards dashboard: earned vs. missed, chart-ready (PROJECT_BRIEF.md 4.1, 8.5).

Built on `services.rewards.score_user`, so every number matches the engine: each
transaction up to the end of the range is scored in date order (caps need the earlier
ones), and only the ones inside the range are reported.

Values are cents of value at your point values (cash back: cents). Each group and the
totals are rounded to whole cents separately, so groups may not add up to the total by a
cent or two.
"""

from __future__ import annotations

import calendar
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.best_card import explain
from app.domain.scoring import ScoredTransaction
from app.models import Card, UserCard
from app.services.credits_tracker import unused_credits_cents
from app.services.lookup import humanize, slug_names
from app.services.rewards import score_user
from app.services.spending import CardInfo, SpendingService, TxFilters, TxRow

GroupBy = Literal["month", "category", "card"]
UNKNOWN_CARD = "unknown"
# Longest range one request may score (about three years).
MAX_RANGE_DAYS = 1100


class DashboardError(Exception):
    def __init__(self, detail: str, status: int = 422) -> None:
        super().__init__(detail)
        self.status = status
        self.detail = detail


def cents(value: Decimal) -> int:
    return int(value.quantize(Decimal(1), rounding=ROUND_HALF_UP))


@dataclass(slots=True)
class Tally:
    spend_cents: int = 0
    earned: Decimal = Decimal(0)
    optimal: Decimal = Decimal(0)
    missed: Decimal = Decimal(0)
    transactions: int = 0

    def add(self, amount_cents: int, scored: ScoredTransaction) -> None:
        self.spend_cents += amount_cents
        self.earned += scored.earned_cents
        self.optimal += scored.optimal_cents
        self.missed += scored.missed_cents
        self.transactions += 1


@dataclass(slots=True)
class Group:
    key: str
    label: str
    color: str | None = None
    tally: Tally = field(default_factory=Tally)


@dataclass(frozen=True, slots=True)
class Summary:
    date_from: date
    date_to: date
    group_by: GroupBy
    totals: Tally
    unknown_card_count: int
    groups: list[Group]
    # Credits left unused in periods that ended in the range (separate from `missed`).
    unused_credits_cents: int = 0


@dataclass(frozen=True, slots=True)
class MissedRow:
    row: TxRow
    best: CardInfo | None
    scored: ScoredTransaction
    reasons: tuple[str, ...]
    # Why the card used earned less (e.g. "Activate 2026 Q4 ..."), from the engine.
    used_notes: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class Missed:
    date_from: date
    date_to: date
    total_missed: Decimal
    count: int
    rows: list[MissedRow]


def default_range(today: date) -> tuple[date, date]:
    """This month and the five before it."""
    index = today.month - 1 - 5
    start = date(today.year + index // 12, index % 12 + 1, 1)
    return start, today


def _months(date_from: date, date_to: date) -> list[date]:
    out: list[date] = []
    current = date_from.replace(day=1)
    while current <= date_to:
        out.append(current)
        days = calendar.monthrange(current.year, current.month)[1]
        current = date.fromordinal(current.toordinal() + days)
    return out


def card_label(info: CardInfo | None) -> str:
    if info is None:
        return "Card not recorded"
    return info.user_card.nickname or info.card.name


class DashboardService:
    def __init__(self, session: AsyncSession, user_id: UUID) -> None:
        self.session = session
        self.user_id = user_id
        self.spending = SpendingService(session, user_id)

    async def _scored_rows(
        self, date_from: date, date_to: date
    ) -> list[tuple[TxRow, ScoredTransaction]]:
        if date_from > date_to:
            raise DashboardError("`from` must be on or before `to`.")
        if (date_to - date_from).days > MAX_RANGE_DAYS:
            raise DashboardError("Pick a range of three years or less.")
        scored = await score_user(self.session, self.user_id, date_to, since=date_from)
        by_id = {s.transaction_id: s for s in scored.report.transactions}
        page = await self.spending.list_page(
            TxFilters(date_from=date_from, date_to=date_to, limit=1_000_000)
        )
        return [(row, by_id[str(row.tx.id)]) for row in page.rows if str(row.tx.id) in by_id]

    async def summary(self, date_from: date, date_to: date, group_by: GroupBy) -> Summary:
        pairs = await self._scored_rows(date_from, date_to)
        totals = Tally()
        groups: dict[str, Group] = {}
        if group_by == "month":
            for start in _months(date_from, date_to):
                key = start.strftime("%Y-%m")
                groups[key] = Group(key, start.strftime("%b %Y"))
        unknown = 0
        for row, scored in pairs:
            amount = row.tx.amount_cents
            totals.add(amount, scored)
            if row.card is None:
                unknown += 1
            group = self._group_for(row, group_by, groups)
            group.tally.add(amount, scored)
        ordered = list(groups.values())
        if group_by != "month":
            ordered.sort(key=lambda g: (-g.tally.earned - g.tally.missed, g.label))
        unused = await unused_credits_cents(self.session, self.user_id, date_from, date_to)
        return Summary(date_from, date_to, group_by, totals, unknown, ordered, unused)

    @staticmethod
    def _group_for(row: TxRow, group_by: GroupBy, groups: dict[str, Group]) -> Group:
        match group_by:
            case "month":
                key = row.tx.occurred_on.strftime("%Y-%m")
                label = row.tx.occurred_on.strftime("%b %Y")
                color = None
            case "category":
                key, label, color = row.category.slug, row.category.name, None
            case "card":
                key = str(row.card.user_card.id) if row.card else UNKNOWN_CARD
                label = card_label(row.card)
                color = row.card.card.color if row.card else None
        if key not in groups:
            groups[key] = Group(key, label, color)
        return groups[key]

    async def missed(self, date_from: date, date_to: date, limit: int) -> Missed:
        pairs = await self._scored_rows(date_from, date_to)
        cards = await self._cards({row.card for row, _ in pairs if row.card is not None})
        misses = [
            (row, scored)
            for row, scored in pairs
            if row.tx.amount_cents > 0 and cents(scored.missed_cents) > 0
        ]
        misses.sort(key=lambda p: (-p[1].missed_cents, -p[0].tx.occurred_on.toordinal()))
        total = sum((s.missed_cents for _, s in misses), Decimal(0))
        names = await slug_names(self.session)
        rows = [
            MissedRow(
                row=row,
                best=cards.get(scored.best_user_card_id or ""),
                scored=scored,
                reasons=tuple(humanize(r, names) for r in explain(scored.best))
                if scored.best
                else (),
                used_notes=tuple(humanize(n, names) for n in scored.earned.notes)
                if scored.earned
                else (),
            )
            for row, scored in misses[:limit]
        ]
        return Missed(date_from, date_to, total, len(misses), rows)

    async def _cards(self, seen: Iterable[CardInfo]) -> dict[str, CardInfo]:
        """Every wallet card by id (the better card may not appear in the range)."""
        out = {str(info.user_card.id): info for info in seen}
        rows = await self.session.execute(
            select(UserCard, Card)
            .join(Card, UserCard.card_id == Card.id)
            .where(UserCard.user_id == self.user_id)
        )
        for user_card, card in rows:
            out.setdefault(str(user_card.id), CardInfo(user_card, card))
        return out
