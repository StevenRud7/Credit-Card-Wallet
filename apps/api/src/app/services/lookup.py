"""Best card now: "which card for Costco / dining / gas?" (PROJECT_BRIEF.md 4.2, 8.6).

Ranks the cards open today for a merchant and/or category, using the engine with
everything the user has logged so far: cap usage this period, rotating activations,
choice picks (and automatic top categories), the merchant's catalog coding (and how it
is confirmed to code on each card or network, from moderated reports), exclusions and
pooling.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain import types as d
from app.domain.best_card import CardRanking, rank_cards
from app.models import Card, Category, Merchant, User, UserCard
from app.models.enums import MerchantConfidence
from app.services.merchant_codings import confirmed_overrides, wallet_cards
from app.services.recurring import user_today
from app.services.rewards import score_user
from app.services.spending import CardInfo


class BestCardError(Exception):
    def __init__(self, detail: str, status: int = 422) -> None:
        super().__init__(detail)
        self.status = status
        self.detail = detail


@dataclass(frozen=True, slots=True)
class Ranked:
    ranking: CardRanking
    card: CardInfo
    program_name: str
    reasons: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class Lookup:
    on: date
    amount_cents: int
    via_portal: bool
    merchant: Merchant | None
    category: Category
    rankings: list[Ranked]
    notes: list[str]


_SLUG_REF = re.compile(r"\b(at|on|excludes|exclude) ([a-z0-9][a-z0-9_-]*)")


def humanize(text: str, names: dict[str, str]) -> str:
    """Engine labels use catalog slugs ("3x at netflix", "on online_groceries"); show names."""

    def swap(m: re.Match[str]) -> str:
        return f"{m.group(1)} {names.get(m.group(2), m.group(2))}"

    return _SLUG_REF.sub(swap, text)


async def slug_names(session: AsyncSession) -> dict[str, str]:
    """Category and merchant slug -> display name (categories win on a clash)."""
    names = dict((await session.execute(select(Merchant.slug, Merchant.name))).all())
    names.update(dict((await session.execute(select(Category.slug, Category.name))).all()))
    return names


class LookupService:
    def __init__(self, session: AsyncSession, user_id: UUID) -> None:
        self.session = session
        self.user_id = user_id

    async def _merchant(self, slug: str | None) -> Merchant | None:
        if not slug:
            return None
        merchant = (
            await self.session.execute(select(Merchant).where(Merchant.slug == slug))
        ).scalar_one_or_none()
        if merchant is None:
            raise BestCardError("Unknown merchant. Pick one from the list.")
        return merchant

    async def _category(self, slug: str | None, merchant: Merchant | None) -> Category:
        if slug:
            category = (
                await self.session.execute(select(Category).where(Category.slug == slug))
            ).scalar_one_or_none()
            if category is None:
                raise BestCardError("Unknown category.")
            return category
        if merchant is None:
            raise BestCardError("Pick a merchant or a category.")
        category = await self.session.get(Category, merchant.default_category_id)
        if category is None:  # pragma: no cover - FK guarantees it
            raise BestCardError("Unknown category.")
        return category

    async def best_card(
        self,
        merchant_slug: str | None,
        category_slug: str | None,
        amount_cents: int,
        via_portal: bool,
    ) -> Lookup:
        merchant = await self._merchant(merchant_slug)
        category = await self._category(category_slug, merchant)
        user = await self.session.get(User, self.user_id)
        today = user_today(user.timezone if user else "UTC")

        scored = await score_user(self.session, self.user_id, today)
        merchant_category = None
        if merchant is not None:
            default = await self.session.get(Category, merchant.default_category_id)
            merchant_category = default.slug if default else None
        spend = d.Spend(
            occurred_on=today,
            amount_cents=amount_cents,
            category=category.slug,
            merchant=merchant.slug if merchant else None,
            merchant_category=merchant_category,
            via_portal=via_portal,
        )
        # Confirmed codings apply unless the user picked a category of their own.
        overrides: dict[str, str] = {}
        if merchant is not None and category.id == merchant.default_category_id:
            overrides = await confirmed_overrides(
                self.session, merchant.id, await wallet_cards(self.session, self.user_id)
            )
        rankings = rank_cards(
            spend, scored.wallet, scored.ctx, scored.ledger, category_overrides=overrides
        )

        cards = {
            str(uc.id): CardInfo(uc, card)
            for uc, card in await self.session.execute(
                select(UserCard, Card)
                .join(Card, UserCard.card_id == Card.id)
                .where(UserCard.user_id == self.user_id)
            )
        }
        names = await slug_names(self.session)
        ranked = [
            Ranked(
                r,
                cards[r.user_card_id],
                scored.ctx.programs[r.program].name,
                tuple(humanize(x, names) for x in r.reasons),
            )
            for r in rankings
            if r.user_card_id in cards
        ]

        notes: list[str] = []
        if not ranked:
            notes.append("Add the cards you hold on Wallet to see which one to use.")
        if merchant is not None:
            if category_slug and merchant.default_category_id != category.id:
                notes.append(
                    f"You picked {category.name}; {merchant.name} usually codes as "
                    f"{names.get(merchant_category or '', merchant_category)}."
                )
            if merchant.confidence is not MerchantConfidence.HIGH:
                notes.append(
                    f"How {merchant.name} codes can vary by card or location; check your statement."
                )
        if ranked and ranked[0].ranking.value_cents <= 0:
            notes.append("None of your open cards earns anything here.")
        return Lookup(today, amount_cents, via_portal, merchant, category, ranked, notes)
