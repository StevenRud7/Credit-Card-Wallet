"""Read-only access to the card catalog (not user-owned)."""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import date
from typing import Any
from uuid import UUID

from sqlalchemy import ColumnElement, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    CapGroup,
    Card,
    CardCategoryExclusion,
    CardCredit,
    CardFee,
    CardPointAward,
    Category,
    ChoiceCategoryOption,
    DataSource,
    EarnRule,
    FieldProvenance,
    Issuer,
    IssuerRule,
    Merchant,
    Network,
    PointPoolingRule,
    ProductChangePath,
    RewardProgram,
    RotatingCalendar,
    SignupBonus,
    TransferPartner,
)
from app.models.enums import CardKind, CardStatus, DataStatus

SOURCES_FIELD = "sources"  # FieldProvenance.field for a card's source URLs (carddata seed)


def in_force(model: Any, on: date) -> ColumnElement[bool]:
    """Rows whose [valid_from, valid_to) window contains `on`."""
    window: ColumnElement[bool] = (model.valid_from <= on) & or_(
        model.valid_to.is_(None), model.valid_to > on
    )
    return window


def quarter_of(on: date) -> tuple[int, int]:
    return on.year, (on.month - 1) // 3 + 1


@dataclass
class EarnRow:
    rule: EarnRule
    category: str | None
    merchant: str | None
    cap: CapGroup | None


@dataclass
class RotatingRow:
    year: int
    quarter: int
    categories: list[str]
    merchants: list[str]
    activation_start: date | None
    activation_deadline: date | None


@dataclass
class PoolingRow:
    program: RewardProgram
    requires_any: list[str]  # card names
    household: bool = False


@dataclass
class TransferRow:
    partner: TransferPartner
    from_program: RewardProgram
    to_program: RewardProgram
    requires_any: list[str]  # card names; empty = any card earning the program
    # The ratio applies to this card (no requirement, or this card is one of them).
    applies: bool


@dataclass
class IssuerRuleRow:
    rule: IssuerRule
    sources: list[str]


@dataclass
class ProductChangeRow:
    path: ProductChangePath
    direction: str  # "to": this card can change into `card`; "from": `card` can change into it
    card: Card


@dataclass
class AwardRow:
    award: CardPointAward
    program: RewardProgram


@dataclass
class ChoiceRow:
    categories: list[str]  # names
    change_frequency: str


@dataclass
class SourceRow:
    url: str
    kind: str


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
    # Current quarter first, then announced future quarters.
    rotating: list[RotatingRow] = field(default_factory=list)
    # Detail only:
    exclusions: list[str] = field(default_factory=list)
    pooling: list[PoolingRow] = field(default_factory=list)
    sources: list[SourceRow] = field(default_factory=list)
    choice_options: list[ChoiceRow] = field(default_factory=list)
    transfers: list[TransferRow] = field(default_factory=list)
    issuer_rules: list[IssuerRuleRow] = field(default_factory=list)
    product_changes: list[ProductChangeRow] = field(default_factory=list)
    awards: list[AwardRow] = field(default_factory=list)


@dataclass(frozen=True, slots=True)
class CardFilters:
    issuer: str | None = None
    network: str | None = None
    status: CardStatus | None = None
    card_kind: CardKind = CardKind.PERSONAL
    min_fee_cents: int | None = None
    max_fee_cents: int | None = None
    query: str | None = None  # name contains (case-insensitive)
    # "issuer" (issuer, then name) | "name" | "fee_asc" | "fee_desc"
    sort: str = "issuer"


def _sort_key(row: CatalogCardRow, sort: str) -> tuple[object, ...]:
    fee = row.fee.annual_fee_cents if row.fee else 0
    name = row.card.name.lower()
    if sort == "name":
        return (name,)
    if sort == "fee_asc":
        return (fee, name)
    if sort == "fee_desc":
        return (-fee, name)
    return (row.issuer.name.lower(), name)


def rule_applies(scope: dict[str, Any], card: Card) -> bool:
    """Whether an issuer rule's `scope` covers applications for `card` (same issuer)."""
    if card.slug in (scope.get("cards") or []):
        return True
    if not scope.get("all_issuer_cards"):
        return False
    kind = scope.get("card_kind")
    return kind is None or kind == card.card_kind.value


def _apply_filters(stmt: Any, f: CardFilters) -> Any:
    stmt = stmt.where(Card.card_kind == f.card_kind)
    if f.issuer:
        stmt = stmt.where(Issuer.slug == f.issuer)
    if f.network:
        stmt = stmt.where(Network.slug == f.network)
    if f.status:
        stmt = stmt.where(Card.status == f.status)
    if f.query:
        pattern = f"%{f.query.strip().lower()}%"
        stmt = stmt.where(
            or_(func.lower(Card.name).like(pattern), func.lower(Issuer.name).like(pattern))
        )
    return stmt


def _fee_in_range(fee: CardFee | None, f: CardFilters) -> bool:
    if f.min_fee_cents is None and f.max_fee_cents is None:
        return True
    if fee is None:
        return False
    return fee.annual_fee_cents >= (f.min_fee_cents or 0) and (
        f.max_fee_cents is None or fee.annual_fee_cents <= f.max_fee_cents
    )


class CatalogRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def verified_cards(
        self, on: date, filters: CardFilters | None = None, *, slug: str | None = None
    ) -> Sequence[CatalogCardRow]:
        """Verified cards with the terms in force on `on`."""
        f = filters or CardFilters()
        stmt = (
            select(Card, Issuer, Network, RewardProgram)
            .join(Issuer, Card.issuer_id == Issuer.id)
            .join(Network, Card.network_id == Network.id)
            .join(RewardProgram, Card.program_id == RewardProgram.id)
            .where(Card.data_status == DataStatus.VERIFIED)
            .order_by(Issuer.name, Card.name)
        )
        stmt = stmt.where(Card.slug == slug) if slug is not None else _apply_filters(stmt, f)
        result = await self.session.execute(stmt)
        rows = {
            card.id: CatalogCardRow(card, issuer, network, program)
            for card, issuer, network, program in result
        }
        if not rows:
            return []
        ids = list(rows)

        for fee in await self._scalars(CardFee, ids, on):
            rows[fee.card_id].fee = fee
        # Fees are effective-dated, so the fee range is checked on today's fee row.
        rows = {k: r for k, r in rows.items() if _fee_in_range(r.fee, f)}
        ids = list(rows)
        if not rows:
            return []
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
        return sorted(rows.values(), key=lambda r: _sort_key(r, f.sort))

    async def card_detail(self, slug: str, on: date) -> CatalogCardRow | None:
        found = await self.verified_cards(on, slug=slug)
        if not found:
            return None
        row = found[0]
        card_id = row.card.id

        exclusions = await self.session.execute(
            select(Category.name, Merchant.name)
            .select_from(CardCategoryExclusion)
            .outerjoin(Category, CardCategoryExclusion.category_id == Category.id)
            .outerjoin(Merchant, CardCategoryExclusion.merchant_id == Merchant.id)
            .where(CardCategoryExclusion.card_id == card_id)
        )
        row.exclusions = [cat or merchant for cat, merchant in exclusions if cat or merchant]

        pooling = (
            (
                await self.session.execute(
                    select(PointPoolingRule).where(PointPoolingRule.card_id == card_id)
                )
            )
            .scalars()
            .all()
        )
        for rule in pooling:
            program = await self.session.get(RewardProgram, rule.pools_into_program_id)
            names = (
                (
                    await self.session.execute(
                        select(Card.name).where(Card.id.in_(rule.requires_any_card_ids))
                    )
                )
                .scalars()
                .all()
            )
            if program is not None:
                row.pooling.append(
                    PoolingRow(program=program, requires_any=list(names), household=rule.household)
                )

        options = (
            (
                await self.session.execute(
                    select(ChoiceCategoryOption).where(ChoiceCategoryOption.card_id == card_id)
                )
            )
            .scalars()
            .all()
        )
        for opt in options:
            category_names = await self._names(Category, set(opt.category_ids))
            row.choice_options.append(
                ChoiceRow(
                    categories=[category_names[c] for c in opt.category_ids if c in category_names],
                    change_frequency=opt.change_frequency.value,
                )
            )

        sources = await self.session.execute(
            select(DataSource.url, DataSource.kind)
            .join(FieldProvenance, FieldProvenance.source_id == DataSource.id)
            .where(
                FieldProvenance.entity_type == "card",
                FieldProvenance.entity_id == card_id,
                FieldProvenance.field == SOURCES_FIELD,
            )
            .order_by(DataSource.kind, DataSource.url)
        )
        for url, kind in sources:
            row.sources.append(SourceRow(url=url, kind=str(kind)))
        await self._explorer_details(row, on)
        return row

    async def _explorer_details(self, row: CatalogCardRow, on: date) -> None:
        """Transfer partners, issuer rules, product changes and point awards."""
        card = row.card
        # Partners of the card's own program and of the programs its points can pool into.
        program_ids = [row.program.id, *(p.program.id for p in row.pooling)]
        partners = (
            (
                await self.session.execute(
                    select(TransferPartner).where(
                        TransferPartner.from_program_id.in_(program_ids),
                        in_force(TransferPartner, on),
                    )
                )
            )
            .scalars()
            .all()
        )
        wanted = {t.to_program_id for t in partners} | set(program_ids)
        programs = {
            p.id: p
            for p in (
                await self.session.execute(
                    select(RewardProgram).where(RewardProgram.id.in_(wanted))
                )
            ).scalars()
        }
        card_names = await self._card_names({c for t in partners for c in t.requires_any_card_ids})
        for t in partners:
            row.transfers.append(
                TransferRow(
                    partner=t,
                    from_program=programs[t.from_program_id],
                    to_program=programs[t.to_program_id],
                    requires_any=[
                        card_names[c] for c in t.requires_any_card_ids if c in card_names
                    ],
                    applies=not t.requires_any_card_ids or card.id in t.requires_any_card_ids,
                )
            )
        row.transfers.sort(
            key=lambda r: (
                r.from_program.id != row.program.id,
                r.from_program.name,
                r.to_program.name.lower(),
                not r.applies,
            )
        )

        rules = (
            (
                await self.session.execute(
                    select(IssuerRule)
                    .where(
                        IssuerRule.issuer_id == card.issuer_id,
                        IssuerRule.data_status.in_([DataStatus.VERIFIED, DataStatus.NEEDS_REVIEW]),
                    )
                    .order_by(IssuerRule.name)
                )
            )
            .scalars()
            .all()
        )
        applying = [r for r in rules if rule_applies(r.scope or {}, card)]
        source_ids = {s for r in applying for s in r.source_ids}
        urls: dict[UUID, str] = {}
        if source_ids:
            result = await self.session.execute(
                select(DataSource.id, DataSource.url).where(DataSource.id.in_(source_ids))
            )
            urls = {source_id: url for source_id, url in result}
        row.issuer_rules = [
            IssuerRuleRow(rule=r, sources=[urls[s] for s in r.source_ids if s in urls])
            for r in applying
        ]

        paths = await self.session.execute(
            select(ProductChangePath, Card)
            .join(
                Card,
                or_(
                    (ProductChangePath.from_card_id == card.id)
                    & (Card.id == ProductChangePath.to_card_id),
                    (ProductChangePath.to_card_id == card.id)
                    & (Card.id == ProductChangePath.from_card_id),
                ),
            )
            .order_by(Card.name)
        )
        row.product_changes = [
            ProductChangeRow(
                path=path, direction="to" if path.from_card_id == card.id else "from", card=other
            )
            for path, other in paths
        ]

        awards = await self.session.execute(
            select(CardPointAward, RewardProgram)
            .join(RewardProgram, CardPointAward.program_id == RewardProgram.id)
            .where(CardPointAward.card_id == card.id, in_force(CardPointAward, on))
            .order_by(CardPointAward.name)
        )
        row.awards = [AwardRow(award=a, program=p) for a, p in awards]

    async def _card_names(self, ids: set[UUID]) -> dict[UUID, str]:
        if not ids:
            return {}
        result = await self.session.execute(select(Card.id, Card.name).where(Card.id.in_(ids)))
        return {card_id: name for card_id, name in result}

    async def programs(self) -> Sequence[tuple[RewardProgram, str | None]]:
        result = await self.session.execute(
            select(RewardProgram, Issuer.name)
            .outerjoin(Issuer, RewardProgram.issuer_id == Issuer.id)
            .order_by(RewardProgram.name)
        )
        return [(program, issuer) for program, issuer in result]

    async def categories(self) -> Sequence[tuple[Category, str | None]]:
        parent = Category.__table__.alias("parent")
        result = await self.session.execute(
            select(Category, parent.c.slug)
            .outerjoin(parent, Category.parent_id == parent.c.id)
            .order_by(Category.name)
        )
        return [(category, parent_slug) for category, parent_slug in result]

    async def merchants(self, query: str, limit: int = 20) -> Sequence[tuple[Merchant, Category]]:
        """Case-insensitive prefix match on the name, then on any alias."""
        text = query.strip().lower()
        if not text:
            return []
        prefix = f"{text}%"
        alias_hit = func.array_to_string(Merchant.aliases, "|").ilike(f"%{text}%")
        result = await self.session.execute(
            select(Merchant, Category)
            .join(Category, Merchant.default_category_id == Category.id)
            .where(or_(func.lower(Merchant.name).like(prefix), alias_hit))
            .order_by(func.lower(Merchant.name).like(prefix).desc(), Merchant.name)
            .limit(limit)
        )
        return [(merchant, category) for merchant, category in result]

    async def _rotating(self, rows: dict[UUID, CatalogCardRow], on: date) -> None:
        """Attach this quarter's and announced later quarters' rotating categories."""
        year, quarter = quarter_of(on)
        result = await self.session.execute(
            select(RotatingCalendar)
            .where(
                RotatingCalendar.card_id.in_(list(rows)),
                or_(
                    RotatingCalendar.year > year,
                    (RotatingCalendar.year == year) & (RotatingCalendar.quarter >= quarter),
                ),
            )
            .order_by(RotatingCalendar.year, RotatingCalendar.quarter)
        )
        calendars = result.scalars().all()
        cats = await self._names(Category, {c for cal in calendars for c in cal.category_ids})
        merchants = await self._names(Merchant, {m for cal in calendars for m in cal.merchant_ids})
        for cal in calendars:
            rows[cal.card_id].rotating.append(
                RotatingRow(
                    year=cal.year,
                    quarter=cal.quarter,
                    categories=[cats[c] for c in cal.category_ids if c in cats],
                    merchants=[merchants[m] for m in cal.merchant_ids if m in merchants],
                    activation_start=cal.activation_start,
                    activation_deadline=cal.activation_deadline,
                )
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
