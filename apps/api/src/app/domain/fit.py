"""Fit analysis and what-if (PROJECT_BRIEF.md 8.10-8.11).

Period and spending
  The analysis covers the 12 months ending on `as_of` (inclusive). It uses either the
  user's transactions in that period or a spending profile (category -> yearly cents),
  turned into one transaction per category on the 1st of each of the 12 months ending in
  `as_of`'s month (yearly // 12 each; the first yearly % 12 months get one more cent, so
  the months add up exactly). Profile spending has no card, so every card is treated as
  having no history of its own (see simulate.py).

What-if
  Both wallets are simulated over the same spending (simulate.py: every purchase on its
  best card, caps filled in order). So values are cap-aware: if a new card's cap runs out,
  later purchases go back to the old cards. Added cards are in steady state
  (`simulate.hypothetical_card`); removed cards are wallet card ids.
  The question is forward-looking ("the wallet you hold today, over a year of spending"),
  so the wallet and household cards are the ones open on `as_of`, each held for the whole
  period: a card opened during the period counts from its start, opened on
  `simulate.steady_open_date` like an added card (intro rates over). Otherwise purchases
  before a recent card's open date would have no card of yours, and an added card would
  look like it wins them. Cards closed by `as_of` are left out.
  - yearly rewards: the simulated total; fees: the regular annual fees in effect on
    `as_of` of the cards open that day; benefits: credits and awards per year at the
    usage percentage (spend-unlocked ones only if the simulated spend on the card reaches
    the threshold); net = rewards - fees (also shown with benefits).
  - overlap %: the share of purchases (spending-weighted, refunds excluded) that the added
    cards do NOT win, i.e. where they don't beat the current best card. 100 when nothing
    is added. Rounded to 0.01.
  - category gains: per spending category, after - before (sums to the rewards change).
  - programs: the programs the open cards earn on `as_of` after pooling.
  - pooling changes: cards that earn in another program after the change (e.g. adding a
    Sapphire makes Freedom points Ultimate Rewards), with the extra value of their points.

Fit (one candidate)
  A what-if that adds the candidate. Steady-state yearly value = marginal rewards - the
  regular annual fee (the brief's definition, without credits). First-year extras = the
  sign-up bonus in effect on `as_of` + credits and awards at the usage percentage
  (default 50%); first-year net = marginal rewards - first-year fee + extras.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field, replace
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal

from app.domain.best_card import format_usd
from app.domain.compare import rate_highlights
from app.domain.credits import DEFAULT_USAGE_PCT, expected_yearly_benefits_cents
from app.domain.earn import earning_program, fmt_multiplier
from app.domain.fees import fee_terms_on, ongoing_fee_cents
from app.domain.periods import add_months
from app.domain.scoring import order
from app.domain.signup_bonus import match_value_cents
from app.domain.simulate import (
    MatchCache,
    Simulation,
    hypothetical_card,
    prepare_wallet,
    simulate_prepared,
    steady_open_date,
)
from app.domain.types import (
    CardTerms,
    EngineContext,
    SignupBonus,
    Spend,
    Transaction,
    WalletCard,
    in_effect,
)
from app.domain.valuation import effective_cpp, points_value_cents

HUNDRED = Decimal(100)
CENT = Decimal("0.01")


def analysis_period(as_of: date) -> tuple[date, date]:
    """The 12 months ending on `as_of`, both ends inclusive."""
    return add_months(as_of + timedelta(days=1), -12), as_of


def profile_transactions(profile: Mapping[str, int], as_of: date) -> tuple[Transaction, ...]:
    """Monthly transactions for a spending profile (see the module docstring)."""
    first = add_months(as_of.replace(day=1), -11)
    out: list[Transaction] = []
    for category in sorted(profile):
        yearly = profile[category]
        if yearly < 0:
            raise ValueError(f"profile spending for {category} can't be negative")
        each, extra = divmod(yearly, 12)
        for i in range(12):
            cents = each + (1 if i < extra else 0)
            if cents:
                out.append(
                    Transaction(
                        id=f"profile-{category}-{i:02}",
                        spend=Spend(add_months(first, i), cents, category),
                    )
                )
    return tuple(out)


@dataclass(frozen=True, slots=True)
class WalletSummary:
    rewards_cents: Decimal
    fees_cents: int
    # Credits and awards per year at the usage percentage.
    benefits_cents: Decimal

    @property
    def net_cents(self) -> Decimal:
        return self.rewards_cents - self.fees_cents

    @property
    def net_with_benefits_cents(self) -> Decimal:
        return self.net_cents + self.benefits_cents


@dataclass(frozen=True, slots=True)
class CategoryChange:
    category: str
    # Purchases in this category over the period.
    spend_cents: int
    before_cents: Decimal
    after_cents: Decimal

    @property
    def gain_cents(self) -> Decimal:
        return self.after_cents - self.before_cents


@dataclass(frozen=True, slots=True)
class PoolingChange:
    user_card_id: str
    card_name: str
    from_program: str
    to_program: str
    # Extra value of the card's points in the new program (after the change's routing).
    extra_cents: Decimal


@dataclass(frozen=True, slots=True)
class WhatIf:
    as_of: date
    period_start: date
    usage_pct: Decimal
    before: WalletSummary
    after: WalletSummary
    overlap_pct: Decimal
    new_categories: tuple[CategoryChange, ...]
    lost_categories: tuple[CategoryChange, ...]
    new_programs: tuple[str, ...]
    lost_programs: tuple[str, ...]
    pooling_changes: tuple[PoolingChange, ...]
    # Ids the added cards got in the simulated wallet, in the order given.
    added_ids: tuple[str, ...]
    reasons: tuple[str, ...]
    before_simulation: Simulation = field(repr=False, compare=False)
    after_simulation: Simulation = field(repr=False, compare=False)

    @property
    def rewards_delta_cents(self) -> Decimal:
        return self.after.rewards_cents - self.before.rewards_cents

    @property
    def fees_delta_cents(self) -> int:
        return self.after.fees_cents - self.before.fees_cents

    @property
    def net_delta_cents(self) -> Decimal:
        return self.after.net_cents - self.before.net_cents


def held_all_period(cards: Sequence[WalletCard], start: date, end: date) -> list[WalletCard]:
    """The cards open on `end`, each held from `start` on (see the module docstring)."""
    return [
        w if w.opened_on <= start else replace(w, opened_on=steady_open_date(w.card, start))
        for w in cards
        if w.is_open_on(end)
    ]


def _common_member(wallet: Sequence[WalletCard]) -> str | None:
    members = {w.member_id for w in wallet}
    return members.pop() if len(members) == 1 else None


def period_transactions(
    transactions: Iterable[Transaction] | None,
    profile: Mapping[str, int] | None,
    as_of: date,
) -> list[Transaction]:
    if (transactions is None) == (profile is None):
        raise ValueError("give either transactions or a spending profile")
    if profile is not None:
        return order(profile_transactions(profile, as_of))
    start, end = analysis_period(as_of)
    return order(t for t in transactions or () if start <= t.spend.occurred_on <= end)


def _summary(
    sim: Simulation, cards: Sequence[WalletCard], ctx: EngineContext, on: date, usage_pct: Decimal
) -> WalletSummary:
    open_cards = [w for w in cards if w.is_open_on(on)]
    return WalletSummary(
        rewards_cents=sim.total_cents,
        fees_cents=sum(ongoing_fee_cents(w.card, on) for w in open_cards),
        benefits_cents=sum(
            (
                expected_yearly_benefits_cents(
                    w.card, on, ctx, usage_pct, sim.spend_by_card.get(w.id, 0)
                )
                for w in open_cards
            ),
            Decimal(0),
        ),
    )


def _programs(cards: Sequence[WalletCard], pool: Sequence[WalletCard], on: date) -> set[str]:
    return {earning_program(w, pool, on) for w in cards if w.is_open_on(on)}


def _pooling_changes(
    before: Sequence[WalletCard],
    after: Sequence[WalletCard],
    *,
    household: Sequence[WalletCard],
    after_sim: Simulation,
    ctx: EngineContext,
    on: date,
) -> list[PoolingChange]:
    before_pool = [*before, *household]
    after_pool = [*after, *household]
    kept = {w.id: w for w in before}
    changes: list[PoolingChange] = []
    for w in after:
        if w.id not in kept or not w.is_open_on(on):
            continue
        was = earning_program(kept[w.id], before_pool, on)
        now = earning_program(w, after_pool, on)
        if was == now:
            continue
        extra = Decimal(0)
        for r in after_sim.routed:
            if r.user_card_id == w.id and r.program is not None:
                old = earning_program(kept[w.id], before_pool, r.occurred_on)
                extra += r.points * (effective_cpp(r.program, ctx) - effective_cpp(old, ctx))
        changes.append(PoolingChange(w.id, w.label, was, now, extra))
    return changes


def _pct(part: int, whole: int) -> Decimal:
    if whole <= 0:
        return HUNDRED
    return (Decimal(part) * HUNDRED / Decimal(whole)).quantize(CENT, rounding=ROUND_HALF_UP)


def what_if(
    wallet: Sequence[WalletCard],
    ctx: EngineContext,
    as_of: date,
    *,
    transactions: Iterable[Transaction] | None = None,
    profile: Mapping[str, int] | None = None,
    added: Sequence[CardTerms] = (),
    removed: Sequence[str] = (),
    household: Sequence[WalletCard] = (),
    usage_pct: Decimal = DEFAULT_USAGE_PCT,
    member_id: str | None = None,
) -> WhatIf:
    """Yearly rewards, fees, benefits and overlap before vs. after adding `added` cards and
    removing the wallet cards whose ids are in `removed` (see the module docstring).

    `wallet` is the member's cards; `household` other members' cards (pooling only).
    Added cards belong to `member_id` (default: the wallet's member when they all share
    one).
    """
    ids = {w.id for w in wallet}
    unknown = [r for r in removed if r not in ids]
    if unknown:
        raise ValueError(f"not in the wallet: {', '.join(unknown)}")
    if not Decimal(0) <= usage_pct <= HUNDRED:
        raise ValueError("usage_pct must be between 0 and 100")
    txns = period_transactions(transactions, profile, as_of)
    start, end = analysis_period(as_of)
    member = member_id if member_id is not None else _common_member(wallet)
    wallet = held_all_period(wallet, start, end)
    household = held_all_period(household, start, end)
    new_cards = [
        hypothetical_card(terms, f"new-{i}-{terms.slug}", start, txns, ctx, member_id=member)
        for i, terms in enumerate(added)
    ]
    prepared = prepare_wallet([*wallet, *new_cards], txns, ctx)
    before = prepared[: len(wallet)]
    gone = set(removed)
    after = [w for w in before if w.id not in gone] + prepared[len(wallet) :]
    cache = MatchCache()
    before_sim = simulate_prepared(txns, before, ctx, household, cache)
    after_sim = simulate_prepared(txns, after, ctx, household, cache)

    added_ids = tuple(w.id for w in new_cards)
    won = sum(after_sim.purchases_by_card.get(i, 0) for i in added_ids)
    overlap = _pct(after_sim.purchases_cents - won, after_sim.purchases_cents)

    spend_by_category: dict[str, int] = defaultdict(int)
    for t in txns:
        if t.spend.amount_cents > 0:
            spend_by_category[t.spend.category] += t.spend.amount_cents
    categories = sorted(after_sim.value_by_category.keys() | before_sim.value_by_category.keys())
    changes = [
        CategoryChange(
            c,
            spend_by_category.get(c, 0),
            before_sim.value_by_category.get(c, Decimal(0)),
            after_sim.value_by_category.get(c, Decimal(0)),
        )
        for c in categories
    ]
    gained = sorted(
        (c for c in changes if c.gain_cents > 0), key=lambda c: (-c.gain_cents, c.category)
    )
    lost = sorted(
        (c for c in changes if c.gain_cents < 0), key=lambda c: (c.gain_cents, c.category)
    )

    programs_before = _programs(before, [*before, *household], end)
    programs_after = _programs(after, [*after, *household], end)
    pooling = _pooling_changes(
        before, after, household=household, after_sim=after_sim, ctx=ctx, on=end
    )

    result = WhatIf(
        as_of=as_of,
        period_start=start,
        usage_pct=usage_pct,
        before=_summary(before_sim, before, ctx, end, usage_pct),
        after=_summary(after_sim, after, ctx, end, usage_pct),
        overlap_pct=overlap,
        new_categories=tuple(gained),
        lost_categories=tuple(lost),
        new_programs=tuple(sorted(programs_after - programs_before)),
        lost_programs=tuple(sorted(programs_before - programs_after)),
        pooling_changes=tuple(pooling),
        added_ids=added_ids,
        reasons=(),
        before_simulation=before_sim,
        after_simulation=after_sim,
    )
    return _with_reasons(result, ctx)


def _program_name(slug: str, ctx: EngineContext) -> str:
    program = ctx.programs.get(slug)
    return program.name if program is not None else slug


def _category_line(changes: Sequence[CategoryChange], verb: str, ctx: EngineContext) -> str:
    parts = [f"{ctx.name(c.category)} ({format_usd(c.gain_cents.copy_abs())})" for c in changes[:3]]
    more = f" and {len(changes) - 3} more" if len(changes) > 3 else ""
    return f"{verb} on {', '.join(parts)}{more}"


def _with_reasons(w: WhatIf, ctx: EngineContext) -> WhatIf:
    reasons: list[str] = []
    delta = w.rewards_delta_cents
    sign = "+" if delta >= 0 else "-"
    reasons.append(
        f"Yearly rewards {format_usd(w.before.rewards_cents)} -> "
        f"{format_usd(w.after.rewards_cents)} ({sign}{format_usd(delta.copy_abs())})"
    )
    if w.added_ids:
        reasons.append(
            f"The new cards beat your current best card on {HUNDRED - w.overlap_pct}% of "
            f"your spending (overlap {w.overlap_pct}%)"
        )
    if w.new_categories:
        reasons.append(_category_line(w.new_categories, "Earns more", ctx))
    if w.lost_categories:
        reasons.append(_category_line(w.lost_categories, "Earns less", ctx))
    for slug in w.new_programs:
        reasons.append(f"New program: {_program_name(slug, ctx)}")
    for slug in w.lost_programs:
        reasons.append(f"No longer earning {_program_name(slug, ctx)}")
    for p in w.pooling_changes:
        sign = "+" if p.extra_cents >= 0 else "-"
        reasons.append(
            f"{p.card_name} points become {_program_name(p.to_program, ctx)} "
            f"({sign}{format_usd(p.extra_cents.copy_abs())} a year)"
        )
    if w.fees_delta_cents:
        reasons.append(
            f"Annual fees {format_usd(w.before.fees_cents)} -> {format_usd(w.after.fees_cents)}"
        )
    net = w.net_delta_cents
    reasons.append(f"Net after fees: {'+' if net >= 0 else '-'}{format_usd(net.copy_abs())} a year")
    return replace(w, reasons=tuple(reasons))


@dataclass(frozen=True, slots=True)
class Fit:
    slug: str
    name: str
    as_of: date
    usage_pct: Decimal
    overlap_pct: Decimal
    new_categories: tuple[CategoryChange, ...]
    new_programs: tuple[str, ...]
    pooling_unlocks: tuple[PoolingChange, ...]
    # Cap-aware yearly rewards the card adds to the wallet.
    marginal_rewards_cents: Decimal
    annual_fee_cents: int
    # Credits and awards per year at `usage_pct`.
    benefits_cents: Decimal
    signup_bonus_cents: Decimal
    # Whether a typical bonus window of the user's spending reaches the minimum (None: no
    # bonus).
    signup_bonus_reachable: bool | None
    first_year_fee_cents: int
    reasons: tuple[str, ...]
    what_if: WhatIf = field(repr=False, compare=False)
    # The categories that gain most, each against the member's best card there
    # (compare.rate_highlights); also in `reasons`.
    highlights: tuple[str, ...] = ()

    @property
    def steady_state_net_cents(self) -> Decimal:
        return self.marginal_rewards_cents - self.annual_fee_cents

    @property
    def first_year_extras_cents(self) -> Decimal:
        return self.signup_bonus_cents + self.benefits_cents

    @property
    def first_year_net_cents(self) -> Decimal:
        return (
            self.marginal_rewards_cents - self.first_year_fee_cents + self.first_year_extras_cents
        )


def _bonus_on(terms: CardTerms, on: date) -> SignupBonus | None:
    return next((b for b in terms.signup_bonuses if in_effect(b.valid_from, b.valid_to, on)), None)


def _bonus_value(
    bonus: SignupBonus | None,
    *,
    candidate: CardTerms,
    new_card: WalletCard,
    pool: Sequence[WalletCard],
    sim: Simulation,
    ctx: EngineContext,
    as_of: date,
) -> tuple[Decimal, Decimal, bool | None]:
    """(bonus value incl. any match, the match part, whether the minimum is reachable)."""
    if bonus is None:
        return Decimal(0), Decimal(0), None
    value = Decimal(0)
    if bonus.cents is not None:
        value = Decimal(bonus.cents)
    elif bonus.points is not None:
        program = bonus.program or candidate.program
        if program == candidate.program:
            program = earning_program(new_card, pool, as_of)
        value = points_value_cents(Decimal(bonus.points), program, ctx)
    # A rewards match on a year of this card's simulated rewards (steady rates, so intro
    # rates aren't counted: conservative).
    match = match_value_cents(bonus, sim.value_by_card.get(new_card.id, Decimal(0)))
    reachable = sim.purchases_cents * bonus.window_days >= bonus.min_spend_cents * 365
    return value + match, match, reachable


def fit(
    candidate: CardTerms,
    wallet: Sequence[WalletCard],
    ctx: EngineContext,
    as_of: date,
    *,
    transactions: Iterable[Transaction] | None = None,
    profile: Mapping[str, int] | None = None,
    household: Sequence[WalletCard] = (),
    usage_pct: Decimal = DEFAULT_USAGE_PCT,
    member_id: str | None = None,
    highlight_scale: Decimal = Decimal(1),
) -> Fit:
    """How `candidate` fits the wallet (see the module docstring). `highlight_scale` turns
    the period's category gains into yearly ones in the highlights (the planner's scale)."""
    w = what_if(
        wallet,
        ctx,
        as_of,
        transactions=transactions,
        profile=profile,
        added=(candidate,),
        household=household,
        usage_pct=usage_pct,
        member_id=member_id,
    )
    new_id = w.added_ids[0]
    after_cards = w.after_simulation.wallet
    new_card = next(c for c in after_cards if c.id == new_id)
    sim = w.after_simulation
    marginal = w.rewards_delta_cents
    fee = ongoing_fee_cents(candidate, as_of)
    first = fee_terms_on(candidate, as_of)
    first_fee = (
        first.first_year_fee_cents
        if first is not None and first.first_year_fee_cents is not None
        else fee
    )
    benefits = expected_yearly_benefits_cents(
        candidate, as_of, ctx, usage_pct, sim.spend_by_card.get(new_id, 0)
    )

    bonus = _bonus_on(candidate, as_of)
    bonus_value = Decimal(0)
    reachable: bool | None = None
    bonus_value, match_cents, reachable = _bonus_value(
        bonus,
        candidate=candidate,
        new_card=new_card,
        pool=[*after_cards, *household],
        sim=sim,
        ctx=ctx,
        as_of=as_of,
    )

    steady = marginal - fee
    highlights = rate_highlights(
        candidate,
        wallet,
        ctx,
        as_of,
        [(c.category, c.gain_cents * highlight_scale) for c in w.new_categories],
        household=household,
        member_id=member_id if member_id is not None else _common_member(wallet),
    )
    reasons = [
        f"Beats your current best card on {HUNDRED - w.overlap_pct}% of your spending "
        f"(overlap {w.overlap_pct}%)",
        *highlights,
    ]
    if len(w.new_categories) > len(highlights):
        reasons.append(_category_line(w.new_categories[len(highlights) :], "Also adds value", ctx))
    for slug in w.new_programs:
        reasons.append(f"New program: {_program_name(slug, ctx)}")
    for p in w.pooling_changes:
        reasons.append(
            f"Makes your {p.card_name} points {_program_name(p.to_program, ctx)}: "
            f"{format_usd(p.extra_cents)} a year more"
        )
    reasons.append(f"Adds {format_usd(marginal)} a year in rewards")
    if fee:
        reasons.append(
            f"After the {format_usd(fee)} annual fee: "
            f"{'+' if steady >= 0 else '-'}{format_usd(steady.copy_abs())} a year"
        )
    else:
        reasons.append("No annual fee")
    if benefits:
        reasons.append(
            f"Credits and awards worth {format_usd(benefits)} a year at {usage_pct}% use"
        )
    if bonus is not None and bonus.has_fixed_reward:
        reasons.append(
            f"Sign-up bonus worth {format_usd(bonus_value - match_cents)} after "
            f"{format_usd(bonus.min_spend_cents)} in {bonus.window_days} days"
            + ("" if reachable else ": more than you usually spend in that time")
        )
    if bonus is not None and bonus.match_multiplier is not None:
        reasons.append(
            f"Rewards match worth about {format_usd(match_cents)}: the first "
            f"{bonus.match_days} days of this card's rewards matched "
            + (
                "dollar for dollar"
                if bonus.match_multiplier == 1
                else f"at {fmt_multiplier(bonus.match_multiplier)}x"
            )
        )
    if first_fee != fee:
        reasons.append(f"First-year fee {format_usd(first_fee)}")

    return Fit(
        slug=candidate.slug,
        name=candidate.name,
        as_of=as_of,
        usage_pct=usage_pct,
        overlap_pct=w.overlap_pct,
        new_categories=w.new_categories,
        new_programs=w.new_programs,
        pooling_unlocks=w.pooling_changes,
        marginal_rewards_cents=marginal,
        annual_fee_cents=fee,
        benefits_cents=benefits,
        signup_bonus_cents=bonus_value,
        signup_bonus_reachable=reachable,
        first_year_fee_cents=first_fee,
        reasons=tuple(reasons),
        what_if=w,
        highlights=highlights,
    )
