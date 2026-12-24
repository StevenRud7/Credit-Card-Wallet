"""Build the pure rewards engine's inputs (`app.domain.types`) from database rows.

The engine never sees ORM objects or sessions: this module is the only bridge. It loads
every effective-dated row (the engine filters by date itself), the user's wallet with
rotating activations and choice selections, the user's own card edits (`personalize`),
and the user's point-value overrides.

A card's first verified terms are assumed to apply before their verification date too
(see `backfill_first_terms`), so spending logged from before then still earns.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass, replace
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
    CardCredit,
    CardFee,
    CardPointAward,
    Category,
    ChoiceCategoryOption,
    ChoiceCategorySelection,
    EarnRule,
    Merchant,
    PointPoolingRule,
    RewardProgram,
    RotatingActivation,
    RotatingCalendar,
    SignupBonus,
    UserCard,
    UserEarnRule,
    UserHiddenEarnRule,
    UserProgramValuation,
    UserRotatingQuarter,
)
from app.models.enums import ChangeFrequency


async def load_context(session: AsyncSession, user_id: UUID) -> d.EngineContext:
    programs = {
        p.slug: d.Program(
            slug=p.slug, name=p.name, kind=d.ProgramKind(p.kind.value), default_cpp=p.default_cpp
        )
        for p in (await session.execute(select(RewardProgram))).scalars()
    }
    cats = (
        await session.execute(
            select(Category.id, Category.slug, Category.parent_id, Category.apple_pay_accepted)
        )
    ).all()
    slug_by_id = {cid: slug for cid, slug, _, _ in cats}
    parents = {slug: slug_by_id.get(parent) if parent else None for _, slug, parent, _ in cats}
    no_apple_pay = frozenset(slug for _, slug, _, accepted in cats if not accepted)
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
    names: dict[str, str] = {}
    for model in (Merchant, Card, Category):  # later wins: categories over same-named slugs
        names.update(dict((await session.execute(select(model.slug, model.name))).all()))
    return d.EngineContext(
        programs=programs,
        category_parents=parents,
        cpp_overrides=overrides,
        no_apple_pay=no_apple_pay,
        names=names,
    )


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
                apple_pay_only=r.apple_pay_only,
                valid_from=r.valid_from,
                valid_to=r.valid_to,
                note=r.notes,
                min_transaction_cents=r.min_transaction_cents,
                intro_months=r.intro_months,
                ratio_tiers=tuple(
                    (Decimal(t["min_pct"]), Decimal(t["multiplier"])) for t in r.ratio_tiers
                ),
                rule_id=str(r.id),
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
                # The issuer lets points combine across household members (e.g. Chase UR).
                household=p.household,
            )
        )

    fees: dict[UUID, list[d.Fee]] = defaultdict(list)
    for f in (await session.execute(select(CardFee).where(CardFee.card_id.in_(ids)))).scalars():
        fees[f.card_id].append(
            d.Fee(f.annual_fee_cents, f.first_year_fee_cents, f.valid_from, f.valid_to)
        )
    credits: dict[UUID, list[d.Credit]] = defaultdict(list)
    for c in (
        await session.execute(select(CardCredit).where(CardCredit.card_id.in_(ids)))
    ).scalars():
        credits[c.card_id].append(
            d.Credit(
                key=c.key,
                name=c.name,
                amount_cents=c.amount_cents,
                frequency=d.CreditFrequency(c.frequency.value),
                reset_basis=d.ResetBasis(c.reset_basis.value),
                every_n_years=c.every_n_years,
                unlock_spend_cents=c.unlock_spend_cents,
                valid_from=c.valid_from,
                valid_to=c.valid_to,
            )
        )
    bonuses: dict[UUID, list[d.SignupBonus]] = defaultdict(list)
    for b in (
        await session.execute(
            select(SignupBonus).where(
                SignupBonus.card_id.in_(ids), SignupBonus.is_public_offer.is_(True)
            )
        )
    ).scalars():
        bonuses[b.card_id].append(
            d.SignupBonus(
                min_spend_cents=b.min_spend_cents,
                window_days=b.window_days,
                points=b.reward_points,
                cents=b.reward_cents,
                program=program_slug.get(b.program_id) if b.program_id else None,
                match_multiplier=b.match_multiplier,
                match_days=b.match_days,
                valid_from=b.valid_from,
                valid_to=b.valid_to,
            )
        )

    awards: dict[UUID, list[d.PointsAward]] = defaultdict(list)
    for a in (
        await session.execute(select(CardPointAward).where(CardPointAward.card_id.in_(ids)))
    ).scalars():
        awards[a.card_id].append(
            d.PointsAward(
                key=a.key,
                name=a.name,
                program=program_slug[a.program_id],
                points=a.points,
                frequency=d.CreditFrequency(a.frequency.value),
                reset_basis=d.ResetBasis(a.reset_basis.value),
                every_n_years=a.every_n_years,
                unlock_spend_cents=a.unlock_spend_cents,
                valid_from=a.valid_from,
                valid_to=a.valid_to,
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
            fees=tuple(fees[card.id]),
            credits=tuple(credits[card.id]),
            signup_bonuses=tuple(bonuses[card.id]),
            awards=tuple(awards[card.id]),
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

    def back[T: (d.EarnRule, d.CapGroup, d.Fee, d.Credit, d.SignupBonus, d.PointsAward)](
        rows: tuple[T, ...],
    ) -> tuple[T, ...]:
        return tuple(replace(r, valid_from=date.min) if r.valid_from == first else r for r in rows)

    return replace(
        terms,
        earn_rules=back(terms.earn_rules),
        cap_groups=back(terms.cap_groups),
        fees=back(terms.fees),
        credits=back(terms.credits),
        signup_bonuses=back(terms.signup_bonuses),
        awards=back(terms.awards),
    )


@dataclass(frozen=True, slots=True)
class CardEdits:
    """A user's own edits to one wallet card (never shared; see models.user.wallet)."""

    hidden_rule_ids: frozenset[str] = frozenset()
    rules: tuple[d.EarnRule, ...] = ()
    quarters: tuple[d.RotatingQuarter, ...] = ()
    caps: tuple[d.CapGroup, ...] = ()

    @property
    def empty(self) -> bool:
        return not (self.hidden_rule_ids or self.rules or self.quarters)


def personalize(terms: d.CardTerms, edits: CardEdits) -> d.CardTerms:
    """The card's terms as this user sees them: catalog rules they hid are dropped, their
    own rules added, and their quarters added or replacing the catalog's for that quarter.
    A card that gets quarters but has no rotating rule gets one (the quarter sets the rate)."""
    if edits.empty:
        return terms
    rules = [r for r in terms.earn_rules if r.rule_id not in edits.hidden_rule_ids]
    rules.extend(edits.rules)
    mine = {(q.year, q.quarter) for q in edits.quarters}
    rotating = [q for q in terms.rotating if (q.year, q.quarter) not in mine]
    rotating.extend(edits.quarters)
    if edits.quarters and not any(r.match_type is d.EarnMatchType.ROTATING for r in rules):
        rate = max(q.multiplier or Decimal(0) for q in edits.quarters)
        rules.append(d.EarnRule(d.EarnMatchType.ROTATING, rate, user_defined=True))
    return replace(
        terms,
        earn_rules=tuple(rules),
        cap_groups=terms.cap_groups + edits.caps,
        rotating=tuple(sorted(rotating, key=lambda q: (q.year, q.quarter))),
    )


async def load_edits(session: AsyncSession, user_id: UUID) -> dict[UUID, CardEdits]:
    """Every wallet card's personal edits for this user."""
    cat_slug = dict((await session.execute(select(Category.id, Category.slug))).all())
    merchant_slug = dict((await session.execute(select(Merchant.id, Merchant.slug))).all())
    hidden: dict[UUID, set[str]] = defaultdict(set)
    for h in (
        await session.execute(
            select(UserHiddenEarnRule).where(UserHiddenEarnRule.user_id == user_id)
        )
    ).scalars():
        hidden[h.user_card_id].add(str(h.earn_rule_id))
    rules: dict[UUID, list[d.EarnRule]] = defaultdict(list)
    caps: dict[UUID, list[d.CapGroup]] = defaultdict(list)
    for r in (
        await session.execute(select(UserEarnRule).where(UserEarnRule.user_id == user_id))
    ).scalars():
        key = f"user-{r.id}" if r.cap_amount_cents and r.cap_period else None
        if key and r.cap_amount_cents and r.cap_period:
            caps[r.user_card_id].append(
                d.CapGroup(
                    key=key,
                    amount_cents=r.cap_amount_cents,
                    period=d.CapPeriod(r.cap_period.value),
                    rate_after_cap=r.rate_after_cap if r.rate_after_cap is not None else Decimal(1),
                )
            )
        rules[r.user_card_id].append(
            d.EarnRule(
                match_type=d.EarnMatchType(r.match_type.value),
                multiplier=r.multiplier,
                category=cat_slug.get(r.category_id) if r.category_id else None,
                merchant=merchant_slug.get(r.merchant_id) if r.merchant_id else None,
                cap_group=key,
                valid_from=r.valid_from or date.min,
                valid_to=r.valid_to,
                note=r.note,
                user_defined=True,
            )
        )
    quarters: dict[UUID, list[d.RotatingQuarter]] = defaultdict(list)
    for q in (
        await session.execute(
            select(UserRotatingQuarter).where(UserRotatingQuarter.user_id == user_id)
        )
    ).scalars():
        key = f"user-q{q.year}-{q.quarter}" if q.cap_amount_cents else None
        if key and q.cap_amount_cents:
            caps[q.user_card_id].append(
                d.CapGroup(key, q.cap_amount_cents, d.CapPeriod.QUARTER, Decimal(1))
            )
        quarters[q.user_card_id].append(
            d.RotatingQuarter(
                year=q.year,
                quarter=q.quarter,
                categories=frozenset(cat_slug[c] for c in q.category_ids if c in cat_slug),
                merchants=frozenset(merchant_slug[m] for m in q.merchant_ids if m in merchant_slug),
                cap_group=key,
                multiplier=q.multiplier,
                requires_activation=q.requires_activation,
                user_defined=True,
            )
        )
    ids = hidden.keys() | rules.keys() | quarters.keys()
    return {
        uc: CardEdits(
            hidden_rule_ids=frozenset(hidden[uc]),
            rules=tuple(rules[uc]),
            quarters=tuple(quarters[uc]),
            caps=tuple(caps[uc]),
        )
        for uc in ids
    }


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
    edits = await load_edits(session, user_id)
    return [
        d.WalletCard(
            id=str(uc.id),
            card=personalize(terms[uc.card_id], edits.get(uc.id, CardEdits())),
            opened_on=uc.opened_on,
            # The wallet's closed date is the last day the card was used (inclusive); the
            # engine's closed_on is exclusive.
            closed_on=uc.closed_on + timedelta(days=1) if uc.closed_on else None,
            activations=frozenset(activations[uc.id]),
            choice_selections=tuple(choices[uc.id]),
            nickname=uc.nickname,
            member_id=str(uc.member_id),
            pays_with_apple_pay=uc.pays_with_apple_pay,
        )
        for uc in user_cards
        if uc.card_id in terms
    ]
