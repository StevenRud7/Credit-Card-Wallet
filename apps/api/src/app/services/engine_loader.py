"""Build the pure rewards engine's inputs (`app.domain.types`) from database rows.

The engine never sees ORM objects or sessions: this module is the only bridge. It loads
every effective-dated row (the engine filters by date itself), the user's wallet with
rotating activations and choice selections, and the user's point-value overrides.

A card's first verified terms are assumed to apply before their verification date too
(see `backfill_first_terms`), so spending logged from before then still earns.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable
from dataclasses import replace
from datetime import date, timedelta
from decimal import Decimal
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain import types as d
from app.models import (
    CapGroup,
    Card,
    CardCategoryExclusion,
    Category,
    ChoiceCategoryOption,
    ChoiceCategorySelection,
    EarnRule,
    Merchant,
    PointPoolingRule,
    RewardProgram,
    RotatingActivation,
    RotatingCalendar,
    UserCard,
    UserProgramValuation,
)
from app.models.enums import ChangeFrequency


async def load_context(session: AsyncSession, user_id: UUID) -> d.EngineContext:
    programs = {
        p.slug: d.Program(
            slug=p.slug, name=p.name, kind=d.ProgramKind(p.kind.value), default_cpp=p.default_cpp
        )
        for p in (await session.execute(select(RewardProgram))).scalars()
    }
    cats = (await session.execute(select(Category.id, Category.slug, Category.parent_id))).all()
    slug_by_id = {cid: slug for cid, slug, _ in cats}
    parents = {slug: slug_by_id.get(parent) if parent else None for _, slug, parent in cats}
    overrides = {
        slug: cpp
        for slug, cpp in (
            await session.execute(
                select(RewardProgram.slug, UserProgramValuation.cpp)
                .join(RewardProgram, UserProgramValuation.program_id == RewardProgram.id)
                .where(UserProgramValuation.user_id == user_id)
            )
        ).all()
    }
    return d.EngineContext(programs=programs, category_parents=parents, cpp_overrides=overrides)


async def load_card_terms(
    session: AsyncSession, card_ids: Iterable[UUID]
) -> dict[UUID, d.CardTerms]:
    ids = list(set(card_ids))
    if not ids:
        return {}
    cards = (
        await session.execute(
            select(Card, RewardProgram.slug)
            .join(RewardProgram, Card.program_id == RewardProgram.id)
            .where(Card.id.in_(ids))
        )
    ).all()
    cat_slug = dict((await session.execute(select(Category.id, Category.slug))).all())
    merchant_slug = dict((await session.execute(select(Merchant.id, Merchant.slug))).all())
    card_slug = dict((await session.execute(select(Card.id, Card.slug))).all())

    caps: dict[UUID, list[CapGroup]] = defaultdict(list)
    cap_key: dict[UUID, str] = {}
    for cap in (await session.execute(select(CapGroup).where(CapGroup.card_id.in_(ids)))).scalars():
        caps[cap.card_id].append(cap)
        cap_key[cap.id] = cap.key

    rules: dict[UUID, list[d.EarnRule]] = defaultdict(list)
    for r in (await session.execute(select(EarnRule).where(EarnRule.card_id.in_(ids)))).scalars():
        rules[r.card_id].append(
            d.EarnRule(
                match_type=d.EarnMatchType(r.match_type.value),
                multiplier=r.multiplier,
                category=cat_slug.get(r.category_id) if r.category_id else None,
                merchant=merchant_slug.get(r.merchant_id) if r.merchant_id else None,
                cap_group=cap_key.get(r.cap_group_id) if r.cap_group_id else None,
                requires_activation=r.requires_activation,
                portal_only=r.portal_only,
                valid_from=r.valid_from,
                valid_to=r.valid_to,
                note=r.notes,
                min_transaction_cents=r.min_transaction_cents,
                intro_months=r.intro_months,
                ratio_tiers=tuple(
                    (Decimal(t["min_pct"]), Decimal(t["multiplier"])) for t in r.ratio_tiers
                ),
            )
        )

    auto_choice: dict[UUID, set[str]] = defaultdict(set)
    for opt in (
        await session.execute(
            select(ChoiceCategoryOption).where(
                ChoiceCategoryOption.card_id.in_(ids),
                ChoiceCategoryOption.change_frequency == ChangeFrequency.AUTOMATIC,
            )
        )
    ).scalars():
        auto_choice[opt.card_id] |= {cat_slug[c] for c in opt.category_ids if c in cat_slug}

    exclusions: dict[UUID, list[d.Exclusion]] = defaultdict(list)
    for x in (
        await session.execute(
            select(CardCategoryExclusion).where(CardCategoryExclusion.card_id.in_(ids))
        )
    ).scalars():
        exclusions[x.card_id].append(
            d.Exclusion(
                category=cat_slug.get(x.category_id) if x.category_id else None,
                merchant=merchant_slug.get(x.merchant_id) if x.merchant_id else None,
                note=x.note,
            )
        )

    rotating: dict[UUID, list[d.RotatingQuarter]] = defaultdict(list)
    for cal in (
        await session.execute(select(RotatingCalendar).where(RotatingCalendar.card_id.in_(ids)))
    ).scalars():
        # Without its own cap, a quarter uses the card's rotating earn rule cap.
        rotating_cap = next(
            (r.cap_group for r in rules[cal.card_id] if r.match_type is d.EarnMatchType.ROTATING),
            None,
        )
        rotating[cal.card_id].append(
            d.RotatingQuarter(
                year=cal.year,
                quarter=cal.quarter,
                categories=frozenset(cat_slug[c] for c in cal.category_ids if c in cat_slug),
                merchants=frozenset(
                    merchant_slug[m] for m in cal.merchant_ids if m in merchant_slug
                ),
                cap_group=cap_key.get(cal.cap_group_id) if cal.cap_group_id else rotating_cap,
            )
        )

    pooling: dict[UUID, list[d.PoolingRule]] = defaultdict(list)
    program_slug = dict((await session.execute(select(RewardProgram.id, RewardProgram.slug))).all())
    for p in (
        await session.execute(select(PointPoolingRule).where(PointPoolingRule.card_id.in_(ids)))
    ).scalars():
        pooling[p.card_id].append(
            d.PoolingRule(
                pools_into=program_slug[p.pools_into_program_id],
                requires_any=frozenset(
                    card_slug[c] for c in p.requires_any_card_ids if c in card_slug
                ),
            )
        )

    out: dict[UUID, d.CardTerms] = {}
    for card, program in cards:
        out[card.id] = d.CardTerms(
            slug=card.slug,
            name=card.name,
            program=program,
            earn_rules=tuple(rules[card.id]),
            cap_groups=tuple(
                d.CapGroup(
                    key=c.key,
                    amount_cents=c.cap_amount_cents,
                    period=d.CapPeriod(c.period.value),
                    rate_after_cap=c.rate_after_cap,
                    valid_from=c.valid_from,
                    valid_to=c.valid_to,
                )
                for c in caps[card.id]
            ),
            exclusions=tuple(exclusions[card.id]),
            rotating=tuple(rotating[card.id]),
            pooling=tuple(pooling[card.id]),
            auto_choice=frozenset(auto_choice[card.id]),
        )
    return {card_id: backfill_first_terms(t) for card_id, t in out.items()}


def backfill_first_terms(terms: d.CardTerms) -> d.CardTerms:
    """Treat the card's FIRST verified terms as also in effect before that date.

    Catalog rows start on the day we verified them, but people log spending from before
    then; without this, every earlier purchase would earn nothing. Rows that start on the
    card's earliest verification date get no start date. Later changes keep their real
    effective dates, and the stored data is unchanged.
    """
    if not terms.earn_rules:
        return terms
    first = min(r.valid_from for r in terms.earn_rules)
    return replace(
        terms,
        earn_rules=tuple(
            replace(r, valid_from=date.min) if r.valid_from == first else r
            for r in terms.earn_rules
        ),
        cap_groups=tuple(
            replace(c, valid_from=date.min) if c.valid_from == first else c
            for c in terms.cap_groups
        ),
    )


async def load_wallet(session: AsyncSession, user_id: UUID) -> list[d.WalletCard]:
    """Every card the user holds (open or closed: the engine checks dates)."""
    user_cards = (
        (await session.execute(select(UserCard).where(UserCard.user_id == user_id))).scalars().all()
    )
    terms = await load_card_terms(session, (uc.card_id for uc in user_cards))
    activations: dict[UUID, set[tuple[int, int]]] = defaultdict(set)
    for a in (
        await session.execute(
            select(RotatingActivation).where(RotatingActivation.user_id == user_id)
        )
    ).scalars():
        activations[a.user_card_id].add((a.year, a.quarter))
    cat_slug = dict((await session.execute(select(Category.id, Category.slug))).all())
    choices: dict[UUID, list[d.ChoiceSelection]] = defaultdict(list)
    for s in (
        await session.execute(
            select(ChoiceCategorySelection).where(ChoiceCategorySelection.user_id == user_id)
        )
    ).scalars():
        choices[s.user_card_id].append(
            d.ChoiceSelection(
                category=cat_slug[s.category_id], valid_from=s.valid_from, valid_to=s.valid_to
            )
        )
    return [
        d.WalletCard(
            id=str(uc.id),
            card=terms[uc.card_id],
            opened_on=uc.opened_on,
            # The wallet's closed date is the last day the card was used (inclusive); the
            # engine's closed_on is exclusive.
            closed_on=uc.closed_on + timedelta(days=1) if uc.closed_on else None,
            activations=frozenset(activations[uc.id]),
            choice_selections=tuple(choices[uc.id]),
            nickname=uc.nickname,
        )
        for uc in user_cards
        if uc.card_id in terms
    ]
