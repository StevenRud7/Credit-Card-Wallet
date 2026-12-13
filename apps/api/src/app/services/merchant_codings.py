"""What we believe about how a merchant codes (PROJECT_BRIEF.md 4.2).

The belief is the merchant's default category (with its source and confidence) plus the
CONFIRMED per-card or per-network codings that moderators accepted from user reports.
Unmoderated reports are never shown publicly.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Card, Category, Merchant, MerchantCardCoding, Network
from app.models.enums import CodingStatus, DataStatus

PUBLIC_CARD_STATUSES = (DataStatus.VERIFIED, DataStatus.RETIRED)


@dataclass(frozen=True, slots=True)
class CodingRow:
    coding: MerchantCardCoding
    card: Card | None
    network: Network | None
    category: Category
    confirmed_on: date


@dataclass(frozen=True, slots=True)
class MerchantBelief:
    merchant: Merchant
    default_category: Category
    codings: list[CodingRow]


async def merchant_belief(session: AsyncSession, slug: str) -> MerchantBelief | None:
    row = (
        await session.execute(
            select(Merchant, Category)
            .join(Category, Category.id == Merchant.default_category_id)
            .where(Merchant.slug == slug)
        )
    ).first()
    if row is None:
        return None
    merchant, default_category = row
    result = await session.execute(
        select(MerchantCardCoding, Card, Network, Category)
        .join(Category, Category.id == MerchantCardCoding.observed_category_id)
        .outerjoin(Card, Card.id == MerchantCardCoding.card_id)
        .outerjoin(Network, Network.id == MerchantCardCoding.network_id)
        .where(
            MerchantCardCoding.merchant_id == merchant.id,
            MerchantCardCoding.status == CodingStatus.CONFIRMED,
            # Per-card codings only for cards users can see.
            or_(Card.id.is_(None), Card.data_status.in_(PUBLIC_CARD_STATUSES)),
        )
        .order_by(Network.name.nulls_first(), Card.name, Category.name)
    )
    codings = [
        CodingRow(
            coding=coding,
            card=card,
            network=network,
            category=category,
            confirmed_on=coding.updated_at.date(),
        )
        for coding, card, network, category in result.tuples()
    ]
    return MerchantBelief(merchant, default_category, codings)
