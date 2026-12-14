"""Annual fee check for one wallet card (PROJECT_BRIEF.md 4.2, 8.7).

Runs the engine's `fee_check` on the card's household member's wallet and spending, with
the credits the user marked as used, and with downgrade candidates from the catalog's
product-change paths (verified cards only). Reasons use names, not catalog slugs.
"""

from __future__ import annotations

from dataclasses import dataclass
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.fees import FeeCheck, fee_check
from app.models import Card, ProductChangePath, UserCard
from app.models.enums import DataStatus
from app.services.engine_loader import load_card_terms
from app.services.lookup import humanize, slug_names
from app.services.tracker_context import TrackerError, load_user_engine


@dataclass(frozen=True, slots=True)
class DowngradeTarget:
    card: Card
    notes: str | None


@dataclass(frozen=True, slots=True)
class FeeCheckView:
    check: FeeCheck
    user_card: UserCard
    card: Card
    targets: dict[str, DowngradeTarget]
    reasons: tuple[str, ...]
    downgrade_reasons: dict[str, tuple[str, ...]]


async def _targets(session: AsyncSession, card_id: UUID) -> list[DowngradeTarget]:
    rows = await session.execute(
        select(ProductChangePath, Card)
        .join(Card, Card.id == ProductChangePath.to_card_id)
        .where(
            ProductChangePath.from_card_id == card_id,
            Card.data_status == DataStatus.VERIFIED,
        )
        .order_by(Card.name)
    )
    return [DowngradeTarget(card, path.notes) for path, card in rows.all()]


async def card_fee_check(session: AsyncSession, user_id: UUID, user_card_id: UUID) -> FeeCheckView:
    engine = await load_user_engine(session, user_id)
    wallet_card = engine.card(str(user_card_id))
    if not wallet_card.is_open_on(engine.today):
        raise TrackerError(409, "This card is closed, so there's no fee to check.")
    user_card, card = engine.rows[wallet_card.id]
    mine, others, txns = engine.member_view(wallet_card)

    targets = await _targets(session, card.id)
    terms = await load_card_terms(session, (t.card.id for t in targets))
    result = fee_check(
        wallet_card.id,
        mine,
        txns,
        engine.ctx,
        engine.today,
        credits_used=engine.usage_for(wallet_card.id),
        downgrade_to=[terms[t.card.id] for t in targets if t.card.id in terms],
        household=others,
    )
    names = await slug_names(session)
    return FeeCheckView(
        check=result,
        user_card=user_card,
        card=card,
        targets={t.card.slug: t for t in targets},
        reasons=tuple(humanize(r, names) for r in result.reasons),
        downgrade_reasons={
            o.slug: tuple(humanize(r, names) for r in o.reasons) for o in result.downgrades
        },
    )
