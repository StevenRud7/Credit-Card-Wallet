"""Score a user's real spending with the rewards engine (earned, optimal, missed).

Transactions are converted to engine inputs and scored in date order, so caps are used
up exactly as the user used them. The resulting cap ledger also feeds best-card advice
("$420 of $1,500 cap left").
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain import types as d
from app.domain.earn import CapLedger
from app.domain.scoring import ScoreReport, score
from app.models import Category, Merchant, Transaction
from app.services.engine_loader import load_context, load_wallet


@dataclass(frozen=True, slots=True)
class UserScore:
    report: ScoreReport
    # With billing-cycle state derived from the spending (use it for best-card advice).
    wallet: list[d.WalletCard]
    ctx: d.EngineContext
    # Scored transaction ids that fall inside the requested range.
    in_range: frozenset[str]

    @property
    def ledger(self) -> CapLedger:
        return self.report.ledger


async def engine_transactions(
    session: AsyncSession, user_id: UUID, until: date
) -> list[d.Transaction]:
    cat_slug = dict((await session.execute(select(Category.id, Category.slug))).all())
    merchants = {
        mid: (slug, default)
        for mid, slug, default in (
            await session.execute(select(Merchant.id, Merchant.slug, Merchant.default_category_id))
        ).all()
    }
    rows = (
        (
            await session.execute(
                select(Transaction).where(
                    Transaction.user_id == user_id, Transaction.occurred_on <= until
                )
            )
        )
        .scalars()
        .all()
    )
    out: list[d.Transaction] = []
    for tx in rows:
        merchant = merchants.get(tx.merchant_id) if tx.merchant_id else None
        out.append(
            d.Transaction(
                id=str(tx.id),
                user_card_id=str(tx.user_card_id) if tx.user_card_id else None,
                spend=d.Spend(
                    occurred_on=tx.occurred_on,
                    amount_cents=tx.amount_cents,
                    category=cat_slug[tx.category_id],
                    merchant=merchant[0] if merchant else None,
                    merchant_category=cat_slug.get(merchant[1]) if merchant else None,
                    via_portal=tx.via_portal,
                    apple_pay=tx.paid_with_apple_pay,
                ),
            )
        )
    return out


async def score_user(
    session: AsyncSession, user_id: UUID, until: date, since: date | None = None
) -> UserScore:
    """Score every transaction up to `until` (caps need the earlier ones too); `in_range`
    marks the ones on or after `since`."""
    wallet = await load_wallet(session, user_id)
    ctx = await load_context(session, user_id)
    txs = await engine_transactions(session, user_id, until)
    report = score(txs, wallet, ctx)
    in_range = frozenset(t.id for t in txs if since is None or t.spend.occurred_on >= since)
    return UserScore(report=report, wallet=list(report.wallet), ctx=ctx, in_range=in_range)
