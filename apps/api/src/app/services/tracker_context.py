"""Engine inputs for the per-card trackers (fee check, credits, sign-up bonus).

Everything a tracker needs about one user, loaded once: the wallet (split by household
member: a card's own member's cards are its wallet, the other members' cards only unlock
household pooling), that member's transactions, the user's point values, credit usage
per (credit key, period start), and "today" in the user's time zone.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain import types as d
from app.domain.credits import CreditUsage as UsageMap
from app.models import Card, CardCredit, Transaction, User, UserCard
from app.repositories.trackers import CreditUsageRepository
from app.services.engine_loader import load_context, load_wallet
from app.services.recurring import user_today
from app.services.rewards import engine_transactions


class TrackerError(Exception):
    def __init__(self, status: int, detail: str) -> None:
        super().__init__(detail)
        self.status = status
        self.detail = detail


@dataclass(frozen=True, slots=True)
class UserEngine:
    """The user's whole wallet and spending as engine inputs."""

    today: date
    ctx: d.EngineContext
    wallet: list[d.WalletCard]
    transactions: list[d.Transaction]
    # Transaction id -> household member id.
    tx_member: dict[str, str]
    # Wallet card id -> (credit key, period start) -> cents used.
    usage: dict[str, dict[tuple[str, date], int]]
    # Wallet card id -> (UserCard, Card).
    rows: dict[str, tuple[UserCard, Card]] = field(default_factory=dict)

    def card(self, user_card_id: str) -> d.WalletCard:
        found = next((w for w in self.wallet if w.id == user_card_id), None)
        if found is None:
            raise TrackerError(404, "Card not found in your wallet.")
        return found

    def member_view(
        self, wallet_card: d.WalletCard
    ) -> tuple[list[d.WalletCard], list[d.WalletCard], list[d.Transaction]]:
        """(the member's cards, other members' cards, the member's transactions)."""
        member = wallet_card.member_id
        mine = [w for w in self.wallet if w.member_id == member]
        others = [w for w in self.wallet if w.member_id != member]
        txns = [t for t in self.transactions if self.tx_member.get(t.id) == member]
        return mine, others, txns

    def usage_for(self, user_card_id: str) -> UsageMap:
        return self.usage.get(user_card_id, {})


async def credit_rows(session: AsyncSession, card_ids: set[UUID]) -> dict[UUID, CardCredit]:
    """Every catalog credit row of these cards, by id."""
    if not card_ids:
        return {}
    rows = await session.execute(select(CardCredit).where(CardCredit.card_id.in_(card_ids)))
    return {c.id: c for c in rows.scalars()}


async def user_today_for(session: AsyncSession, user_id: UUID) -> date:
    user = await session.get(User, user_id)
    return user_today(user.timezone if user else "UTC")


async def load_user_engine(
    session: AsyncSession, user_id: UUID, *, today: date | None = None
) -> UserEngine:
    today = today or await user_today_for(session, user_id)
    wallet = await load_wallet(session, user_id)
    ctx = await load_context(session, user_id)
    txns = await engine_transactions(session, user_id, today)
    tx_member = {
        str(tid): str(mid)
        for tid, mid in (
            await session.execute(
                select(Transaction.id, Transaction.member_id).where(
                    Transaction.user_id == user_id, Transaction.occurred_on <= today
                )
            )
        ).all()
    }
    rows = {
        str(uc.id): (uc, card)
        for uc, card in (
            await session.execute(
                select(UserCard, Card)
                .join(Card, UserCard.card_id == Card.id)
                .where(UserCard.user_id == user_id)
            )
        ).all()
    }
    credits = await credit_rows(session, {card.id for _, card in rows.values()})
    usage: dict[str, dict[tuple[str, date], int]] = defaultdict(dict)
    repo = CreditUsageRepository(session, user_id)
    for u in await repo.for_cards([uc.id for uc, _ in rows.values()]):
        credit = credits.get(u.card_credit_id)
        if credit is not None:
            usage[str(u.user_card_id)][(credit.key, u.period_start)] = u.amount_used_cents
    return UserEngine(
        today=today,
        ctx=ctx,
        wallet=wallet,
        transactions=txns,
        tx_member=tx_member,
        usage=dict(usage),
        rows=rows,
    )
