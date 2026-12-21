"""Coverage for one household member: how their cards overlap, gaps, redundant cards.

The engine does the work (`domain.coverage`); this module loads its inputs:
- the member's open cards, with billing-cycle state and cap usage so far from scoring
  every transaction up to today (as best-card advice does); other members' cards go in
  as `household` (they only unlock pooling);
- categories: every top-level category, plus each category the member spent in over the
  last 12 months, ordered by that spending.

"Today" is the user's own date (their time zone).
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from uuid import UUID

from sqlalchemy import select

from app.domain import types as d
from app.domain.coverage import Coverage, coverage
from app.domain.fees import ongoing_fee_cents
from app.domain.fit import analysis_period
from app.models import Card, Issuer, Network, UserCard
from app.services.lookup import humanize
from app.services.recommendations import RecommendationService
from app.services.rewards import score_user


@dataclass(frozen=True, slots=True)
class CoverageCardInfo:
    """What the UI shows about a wallet card (never issuer art)."""

    user_card_id: str
    name: str
    card_slug: str
    issuer: str
    network: str
    color: str
    annual_fee_cents: int


@dataclass(frozen=True, slots=True)
class CoverageReport:
    as_of: date
    period: tuple[date, date]
    member_id: UUID
    member_name: str
    ctx: d.EngineContext
    result: Coverage
    cards: list[CoverageCardInfo]
    category_names: dict[str, str]

    def humanize(self, text: str) -> str:
        """Engine labels use slugs ("3x on dining"); show display names."""
        return humanize(text, self.ctx.names)


class CoverageService(RecommendationService):
    async def coverage(self, member_id: UUID | None) -> CoverageReport:
        setup = await self._setup(member_id, None)
        mine = str(setup.member.id)
        scored = await score_user(self.session, self.user_id, setup.today)
        wallet = [w for w in scored.wallet if w.member_id == mine]
        household = [w for w in scored.wallet if w.member_id != mine]

        spend: dict[str, int] = defaultdict(int)
        for tx in setup.transactions or ():
            spend[tx.spend.category] += tx.spend.amount_cents
        spent = {c: v for c, v in spend.items() if v > 0}
        top_level = sorted(
            (c for c, parent in scored.ctx.category_parents.items() if parent is None),
            key=lambda c: setup.category_names.get(c, c),
        )
        result = coverage(
            wallet,
            scored.ctx,
            setup.today,
            [*top_level, *sorted(spent)],
            spend=spent,
            ledger=scored.ledger,
            household=household,
        )

        open_ids = {w.id for w in wallet if w.is_open_on(setup.today)}
        by_id = {w.id: w for w in wallet}
        rows = (
            await self.session.execute(
                select(UserCard.id, Card.slug, Card.color, Issuer.name, Network.name)
                .join(Card, UserCard.card_id == Card.id)
                .join(Issuer, Card.issuer_id == Issuer.id)
                .join(Network, Card.network_id == Network.id)
                .where(UserCard.user_id == self.user_id, UserCard.member_id == setup.member.id)
            )
        ).all()
        cards = [
            CoverageCardInfo(
                user_card_id=str(uc_id),
                name=by_id[str(uc_id)].label,
                card_slug=slug,
                issuer=issuer,
                network=network,
                color=color,
                annual_fee_cents=ongoing_fee_cents(by_id[str(uc_id)].card, setup.today),
            )
            for uc_id, slug, color, issuer, network in rows
            if str(uc_id) in open_ids
        ]
        cards.sort(key=lambda c: (c.name, c.user_card_id))
        return CoverageReport(
            as_of=setup.today,
            period=analysis_period(setup.today),
            member_id=setup.member.id,
            member_name=setup.member.name,
            ctx=scored.ctx,
            result=result,
            cards=cards,
            category_names=setup.category_names,
        )
