"""What we believe about how a merchant codes (PROJECT_BRIEF.md 4.2).

The belief is the merchant's default category (with its source and confidence) plus the
CONFIRMED per-card or per-network codings that moderators accepted from user reports.
Unmoderated reports are never shown publicly.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date
from uuid import UUID

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Card, Category, Merchant, MerchantCardCoding, Network, UserCard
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
        for coding, card, network, category in result
    ]
    return MerchantBelief(merchant, default_category, codings)


async def confirmed_overrides(
    session: AsyncSession, merchant_id: UUID, wallet: Mapping[str, tuple[UUID, UUID]]
) -> dict[str, str]:
    """Wallet card id -> the category the merchant is CONFIRMED to code as on that card.

    `wallet` maps a wallet card id to its (catalog card id, network id). A per-card coding
    wins over a per-network one; among several, the most reported (then the most recently
    confirmed) wins. Cards without a confirmed coding are left out.
    """
    if not wallet:
        return {}
    card_ids = {card for card, _ in wallet.values()}
    network_ids = {network for _, network in wallet.values()}
    rows = (
        await session.execute(
            select(MerchantCardCoding, Category.slug)
            .join(Category, Category.id == MerchantCardCoding.observed_category_id)
            .where(
                MerchantCardCoding.merchant_id == merchant_id,
                MerchantCardCoding.status == CodingStatus.CONFIRMED,
                or_(
                    MerchantCardCoding.card_id.in_(card_ids),
                    MerchantCardCoding.network_id.in_(network_ids),
                ),
            )
            .order_by(MerchantCardCoding.report_count.desc(), MerchantCardCoding.updated_at.desc())
        )
    ).all()
    by_card: dict[UUID, str] = {}
    by_network: dict[UUID, str] = {}
    for coding, slug in rows:
        if coding.card_id is not None:
            by_card.setdefault(coding.card_id, slug)
        elif coding.network_id is not None:
            by_network.setdefault(coding.network_id, slug)
    out: dict[str, str] = {}
    for wallet_id, (card_id, network_id) in wallet.items():
        found = by_card.get(card_id) or by_network.get(network_id)
        if found is not None:
            out[wallet_id] = found
    return out


async def wallet_cards(session: AsyncSession, user_id: UUID) -> dict[str, tuple[UUID, UUID]]:
    """Wallet card id -> (catalog card id, network id), for `confirmed_overrides`."""
    rows = await session.execute(
        select(UserCard.id, Card.id, Card.network_id)
        .join(Card, Card.id == UserCard.card_id)
        .where(UserCard.user_id == user_id)
    )
    return {str(uc): (card, network) for uc, card, network in rows.all()}
