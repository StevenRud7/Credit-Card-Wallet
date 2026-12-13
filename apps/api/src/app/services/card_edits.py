"""A user's own edits to a card in their wallet (never to the shared catalog).

Card terms come from the verified catalog, but a user may know better for their own
card: a bonus we missed, one that doesn't apply to them, or a rotating quarter's terms we
haven't published. Edits are stored per wallet card in user-owned tables, so they only
ever change that user's numbers and they're kept across sign-ins. `engine_loader`
applies them (`personalize`).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal
from typing import Any
from uuid import UUID

from sqlalchemy import delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    CapGroup,
    Category,
    EarnRule,
    Merchant,
    RotatingCalendar,
    UserCard,
    UserEarnRule,
    UserHiddenEarnRule,
    UserRotatingQuarter,
)
from app.models.enums import CapPeriod, EarnMatchType
from app.repositories.catalog import quarter_of
from app.repositories.wallet import UserCardRepository
from app.services.wallet import WalletError

MAX_RULES = 50
MAX_QUARTERS = 40
MAX_MULTIPLIER = Decimal(100)
MAX_CAP_CENTS = 100_000_000
USER_MATCH_TYPES = {
    EarnMatchType.BASE,
    EarnMatchType.CATEGORY,
    EarnMatchType.MERCHANT,
    EarnMatchType.PORTAL,
}


@dataclass(frozen=True, slots=True)
class CatalogRuleView:
    rule: EarnRule
    category: Category | None
    merchant: Merchant | None
    cap: CapGroup | None
    hidden: bool


@dataclass(frozen=True, slots=True)
class UserRuleView:
    rule: UserEarnRule
    category: Category | None
    merchant: Merchant | None


@dataclass(frozen=True, slots=True)
class QuarterView:
    year: int
    quarter: int
    categories: list[Category]
    merchants: list[Merchant]
    multiplier: Decimal | None  # None: the card's rotating rule rate
    cap_amount_cents: int | None
    requires_activation: bool
    yours: bool
    # A catalog quarter the user replaced with their own.
    replaced: bool = False
    note: str | None = None


@dataclass(slots=True)
class TermsView:
    user_card: UserCard
    catalog_rules: list[CatalogRuleView] = field(default_factory=list)
    your_rules: list[UserRuleView] = field(default_factory=list)
    quarters: list[QuarterView] = field(default_factory=list)

    @property
    def customized(self) -> bool:
        return bool(
            self.your_rules
            or any(r.hidden for r in self.catalog_rules)
            or any(q.yours for q in self.quarters)
        )


def _decimal(value: Any, what: str, *, maximum: Decimal) -> Decimal:
    try:
        number = Decimal(str(value))
    except ArithmeticError, ValueError:
        raise WalletError(422, f"{what} isn't a number.") from None
    if not number.is_finite() or number < 0 or number > maximum:
        raise WalletError(422, f"{what} must be between 0 and {maximum}.")
    return number


def _cap(value: int | None) -> int | None:
    if value is None:
        return None
    if not 0 < value <= MAX_CAP_CENTS:
        raise WalletError(422, "A cap must be more than $0 and at most $1,000,000.")
    return value


class CardEditsService:
    def __init__(self, session: AsyncSession, user_id: UUID) -> None:
        self.session = session
        self.user_id = user_id
        self.cards = UserCardRepository(session, user_id)

    async def _user_card(self, user_card_id: UUID) -> UserCard:
        uc = await self.cards.get(user_card_id)
        if uc is None:
            raise WalletError(404, "Card not found in your wallet.")
        return uc

    async def _category(self, slug: str | None) -> Category | None:
        if not slug:
            return None
        row = (
            await self.session.execute(select(Category).where(Category.slug == slug))
        ).scalar_one_or_none()
        if row is None:
            raise WalletError(422, f"Unknown category {slug!r}.")
        return row

    async def _merchant(self, slug: str | None) -> Merchant | None:
        if not slug:
            return None
        row = (
            await self.session.execute(select(Merchant).where(Merchant.slug == slug))
        ).scalar_one_or_none()
        if row is None:
            raise WalletError(422, f"Unknown merchant {slug!r}.")
        return row

    # ---- reading ----

    async def terms(self, user_card_id: UUID, on: date) -> TermsView:
        """Catalog rules in force today or later (with your hidden flags), your rules, and
        rotating quarters from this quarter on (catalog and yours)."""
        uc = await self._user_card(user_card_id)
        view = TermsView(uc)
        cats = {c.id: c for c in (await self.session.execute(select(Category))).scalars()}
        merchants = {m.id: m for m in (await self.session.execute(select(Merchant))).scalars()}
        caps = {
            c.id: c
            for c in (
                await self.session.execute(select(CapGroup).where(CapGroup.card_id == uc.card_id))
            ).scalars()
        }
        hidden = set(
            (
                await self.session.execute(
                    select(UserHiddenEarnRule.earn_rule_id).where(
                        UserHiddenEarnRule.user_id == self.user_id,
                        UserHiddenEarnRule.user_card_id == uc.id,
                    )
                )
            ).scalars()
        )
        for r in (
            await self.session.execute(
                select(EarnRule)
                .where(
                    EarnRule.card_id == uc.card_id,
                    or_(EarnRule.valid_to.is_(None), EarnRule.valid_to > on),
                )
                .order_by(EarnRule.multiplier.desc(), EarnRule.match_type)
            )
        ).scalars():
            view.catalog_rules.append(
                CatalogRuleView(
                    rule=r,
                    category=cats.get(r.category_id) if r.category_id else None,
                    merchant=merchants.get(r.merchant_id) if r.merchant_id else None,
                    cap=caps.get(r.cap_group_id) if r.cap_group_id else None,
                    hidden=r.id in hidden,
                )
            )
        for ur in (
            await self.session.execute(
                select(UserEarnRule)
                .where(UserEarnRule.user_id == self.user_id, UserEarnRule.user_card_id == uc.id)
                .order_by(UserEarnRule.created_at)
            )
        ).scalars():
            view.your_rules.append(
                UserRuleView(
                    rule=ur,
                    category=cats.get(ur.category_id) if ur.category_id else None,
                    merchant=merchants.get(ur.merchant_id) if ur.merchant_id else None,
                )
            )

        year, quarter = quarter_of(on)
        current = year * 4 + quarter
        yours = {
            (q.year, q.quarter): q
            for q in (
                await self.session.execute(
                    select(UserRotatingQuarter).where(
                        UserRotatingQuarter.user_id == self.user_id,
                        UserRotatingQuarter.user_card_id == uc.id,
                    )
                )
            ).scalars()
        }
        rotating_rule = next(
            (v.rule for v in view.catalog_rules if v.rule.match_type is EarnMatchType.ROTATING),
            None,
        )
        rotating_cap = (
            caps.get(rotating_rule.cap_group_id)
            if rotating_rule and rotating_rule.cap_group_id
            else None
        )
        for cal in (
            await self.session.execute(
                select(RotatingCalendar).where(RotatingCalendar.card_id == uc.card_id)
            )
        ).scalars():
            if cal.year * 4 + cal.quarter < current:
                continue
            view.quarters.append(
                QuarterView(
                    year=cal.year,
                    quarter=cal.quarter,
                    categories=[cats[c] for c in cal.category_ids if c in cats],
                    merchants=[merchants[m] for m in cal.merchant_ids if m in merchants],
                    multiplier=rotating_rule.multiplier if rotating_rule else None,
                    cap_amount_cents=rotating_cap.cap_amount_cents if rotating_cap else None,
                    requires_activation=bool(rotating_rule and rotating_rule.requires_activation),
                    yours=False,
                    replaced=(cal.year, cal.quarter) in yours,
                )
            )
        for (y, q), row in yours.items():
            view.quarters.append(
                QuarterView(
                    year=y,
                    quarter=q,
                    categories=[cats[c] for c in row.category_ids if c in cats],
                    merchants=[merchants[m] for m in row.merchant_ids if m in merchants],
                    multiplier=row.multiplier,
                    cap_amount_cents=row.cap_amount_cents,
                    requires_activation=row.requires_activation,
                    yours=True,
                    note=row.note,
                )
            )
        view.quarters.sort(key=lambda v: (v.year, v.quarter, v.yours))
        return view

    # ---- your rules ----

    async def add_rule(self, user_card_id: UUID, data: dict[str, Any]) -> None:
        uc = await self._user_card(user_card_id)
        count = (
            await self.session.execute(
                select(func.count())
                .select_from(UserEarnRule)
                .where(UserEarnRule.user_id == self.user_id, UserEarnRule.user_card_id == uc.id)
            )
        ).scalar_one()
        if count >= MAX_RULES:
            raise WalletError(422, f"A card can have at most {MAX_RULES} of your own rules.")
        match = EarnMatchType(data["match_type"])
        if match not in USER_MATCH_TYPES:
            raise WalletError(422, "Rules can match a category, a merchant, a portal or all spend.")
        category = await self._category(data.get("category_slug"))
        merchant = await self._merchant(data.get("merchant_slug"))
        if match is EarnMatchType.CATEGORY and category is None:
            raise WalletError(422, "Pick the category this rule applies to.")
        if match is EarnMatchType.MERCHANT and merchant is None:
            raise WalletError(422, "Pick the merchant this rule applies to.")
        if match is EarnMatchType.BASE and (category or merchant):
            raise WalletError(422, "A base rate applies to all spend: no category or merchant.")
        if match is not EarnMatchType.MERCHANT and merchant is not None:
            raise WalletError(422, "Only merchant rules name a merchant.")
        cap = _cap(data.get("cap_amount_cents"))
        period = data.get("cap_period")
        if (cap is None) != (period is None):
            raise WalletError(422, "A cap needs both an amount and a period.")
        valid_from, valid_to = data.get("valid_from"), data.get("valid_to")
        if valid_from and valid_to and valid_to <= valid_from:
            raise WalletError(422, "The end date must be after the start date.")
        rate_after = data.get("rate_after_cap")
        self.session.add(
            UserEarnRule(
                user_id=self.user_id,
                user_card_id=uc.id,
                match_type=match,
                category_id=category.id if category else None,
                merchant_id=merchant.id if merchant else None,
                multiplier=_decimal(data["multiplier"], "The rate", maximum=MAX_MULTIPLIER),
                cap_amount_cents=cap,
                cap_period=CapPeriod(period) if period else None,
                rate_after_cap=(
                    _decimal(rate_after, "The rate after the cap", maximum=MAX_MULTIPLIER)
                    if rate_after is not None
                    else None
                ),
                valid_from=valid_from,
                valid_to=valid_to,
                note=(data.get("note") or "").strip() or None,
            )
        )
        await self.session.commit()

    async def remove_rule(self, user_card_id: UUID, rule_id: UUID) -> None:
        uc = await self._user_card(user_card_id)
        result = await self.session.execute(
            delete(UserEarnRule).where(
                UserEarnRule.id == rule_id,
                UserEarnRule.user_id == self.user_id,
                UserEarnRule.user_card_id == uc.id,
            )
        )
        if not result.rowcount:  # type: ignore[attr-defined]
            raise WalletError(404, "That rule isn't one of yours on this card.")
        await self.session.commit()

    # ---- hiding catalog rules ----

    async def set_hidden(self, user_card_id: UUID, earn_rule_id: UUID, hidden: bool) -> None:
        uc = await self._user_card(user_card_id)
        rule = await self.session.get(EarnRule, earn_rule_id)
        if rule is None or rule.card_id != uc.card_id:
            raise WalletError(404, "That rule isn't part of this card.")
        existing = (
            await self.session.execute(
                select(UserHiddenEarnRule).where(
                    UserHiddenEarnRule.user_id == self.user_id,
                    UserHiddenEarnRule.user_card_id == uc.id,
                    UserHiddenEarnRule.earn_rule_id == rule.id,
                )
            )
        ).scalar_one_or_none()
        if hidden and existing is None:
            self.session.add(
                UserHiddenEarnRule(user_id=self.user_id, user_card_id=uc.id, earn_rule_id=rule.id)
            )
        elif not hidden and existing is not None:
            await self.session.delete(existing)
        await self.session.commit()

    # ---- your rotating quarters ----

    async def set_quarter(
        self, user_card_id: UUID, year: int, quarter: int, data: dict[str, Any]
    ) -> None:
        uc = await self._user_card(user_card_id)
        if not 1 <= quarter <= 4 or not 2000 <= year <= 2100:
            raise WalletError(422, "Pick a quarter from 1 to 4 of a real year.")
        categories = [await self._category(s) for s in data.get("category_slugs", [])]
        merchants = [await self._merchant(s) for s in data.get("merchant_slugs", [])]
        if not categories and not merchants:
            raise WalletError(422, "Add at least one category or merchant for the quarter.")
        existing = (
            await self.session.execute(
                select(UserRotatingQuarter).where(
                    UserRotatingQuarter.user_id == self.user_id,
                    UserRotatingQuarter.user_card_id == uc.id,
                    UserRotatingQuarter.year == year,
                    UserRotatingQuarter.quarter == quarter,
                )
            )
        ).scalar_one_or_none()
        if existing is None:
            count = (
                await self.session.execute(
                    select(func.count())
                    .select_from(UserRotatingQuarter)
                    .where(
                        UserRotatingQuarter.user_id == self.user_id,
                        UserRotatingQuarter.user_card_id == uc.id,
                    )
                )
            ).scalar_one()
            if count >= MAX_QUARTERS:
                raise WalletError(422, f"A card can have at most {MAX_QUARTERS} of your quarters.")
            existing = UserRotatingQuarter(
                user_id=self.user_id, user_card_id=uc.id, year=year, quarter=quarter
            )
            self.session.add(existing)
        existing.category_ids = list(dict.fromkeys(c.id for c in categories if c))
        existing.merchant_ids = list(dict.fromkeys(m.id for m in merchants if m))
        existing.multiplier = _decimal(data["multiplier"], "The rate", maximum=MAX_MULTIPLIER)
        existing.cap_amount_cents = _cap(data.get("cap_amount_cents"))
        existing.requires_activation = bool(data.get("requires_activation", True))
        existing.note = (data.get("note") or "").strip() or None
        await self.session.commit()

    async def remove_quarter(self, user_card_id: UUID, year: int, quarter: int) -> None:
        uc = await self._user_card(user_card_id)
        result = await self.session.execute(
            delete(UserRotatingQuarter).where(
                UserRotatingQuarter.user_id == self.user_id,
                UserRotatingQuarter.user_card_id == uc.id,
                UserRotatingQuarter.year == year,
                UserRotatingQuarter.quarter == quarter,
            )
        )
        if not result.rowcount:  # type: ignore[attr-defined]
            raise WalletError(404, "You have no quarter of your own for that period.")
        await self.session.commit()

    async def reset(self, user_card_id: UUID) -> None:
        """Remove every edit on this card: back to the catalog's terms."""
        uc = await self._user_card(user_card_id)
        for model in (UserEarnRule, UserHiddenEarnRule, UserRotatingQuarter):
            await self.session.execute(
                delete(model).where(
                    model.user_id == self.user_id,
                    model.user_card_id == uc.id,
                )
            )
        await self.session.commit()

    async def customized_ids(self, user_card_ids: list[UUID]) -> set[UUID]:
        """Which of these wallet cards have edits."""
        out: set[UUID] = set()
        for model in (UserEarnRule, UserHiddenEarnRule, UserRotatingQuarter):
            out |= set(
                (
                    await self.session.execute(
                        select(model.user_card_id).where(
                            model.user_id == self.user_id,
                            model.user_card_id.in_(user_card_ids),
                        )
                    )
                ).scalars()
            )
        return out
