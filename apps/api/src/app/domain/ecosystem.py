"""Ecosystem view: programs, pooling in effect, pooling within reach, and its value.

Over the same 12-month period and spending as fit analysis (transactions or a spending
profile, see fit.py), on `as_of`:
- programs: the programs the open cards earn in, after pooling.
- links: pooling in effect (e.g. Freedom -> Ultimate Rewards via the Sapphire), with the
  qualifying cards; `household` marks links that rely on another member's card.
- pooling value: the wallet's simulated yearly rewards with pooling minus the same with
  every pooling rule switched off (routing re-done both times, so cards that pooling
  makes the best choice are credited too).
- opportunities: pooling rules not in effect, with the cards that would unlock them and
  the extra yearly value of pooling alone (the wallet simulated as if the rule were
  met, minus as is). The value of the new card's own earning is NOT included: run a fit
  analysis on it for that.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, replace
from datetime import date
from decimal import Decimal

from app.domain.best_card import format_usd
from app.domain.earn import earning_program, pooling_partners
from app.domain.fit import period_transactions
from app.domain.simulate import MatchCache, prepare_wallet, simulate_prepared
from app.domain.types import EngineContext, PoolingRule, Transaction, WalletCard


@dataclass(frozen=True, slots=True)
class ProgramHolding:
    program: str
    name: str
    user_card_ids: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class PoolingLink:
    user_card_id: str
    card_name: str
    from_program: str
    into_program: str
    via_user_card_ids: tuple[str, ...]
    # True when only another household member's card makes it work.
    household: bool


@dataclass(frozen=True, slots=True)
class PoolingOpportunity:
    user_card_id: str
    card_name: str
    from_program: str
    into_program: str
    # Card product slugs, any of which would unlock it.
    needs_any: tuple[str, ...]
    # Whether another household member's card would also do.
    household_ok: bool
    extra_cents: Decimal


@dataclass(frozen=True, slots=True)
class Ecosystem:
    as_of: date
    programs: tuple[ProgramHolding, ...]
    links: tuple[PoolingLink, ...]
    opportunities: tuple[PoolingOpportunity, ...]
    rewards_cents: Decimal
    pooling_value_cents: Decimal
    reasons: tuple[str, ...]


def _name(slug: str, ctx: EngineContext) -> str:
    program = ctx.programs.get(slug)
    return program.name if program is not None else slug


def ecosystem(
    wallet: Sequence[WalletCard],
    ctx: EngineContext,
    as_of: date,
    *,
    transactions: Iterable[Transaction] | None = None,
    profile: Mapping[str, int] | None = None,
    household: Sequence[WalletCard] = (),
) -> Ecosystem:
    """The wallet's programs and pooling (see the module docstring)."""
    txns = period_transactions(transactions, profile, as_of)
    prepared = prepare_wallet(wallet, txns, ctx)
    pool = [*prepared, *household]
    cache = MatchCache()
    base = simulate_prepared(txns, prepared, ctx, household, cache)
    unpooled = [replace(w, card=replace(w.card, pooling=())) for w in prepared]
    no_pooling = simulate_prepared(txns, unpooled, ctx, household, cache)

    open_cards = [w for w in prepared if w.is_open_on(as_of)]
    by_program: dict[str, list[str]] = {}
    links: list[PoolingLink] = []
    opportunities: list[PoolingOpportunity] = []
    for w in open_cards:
        by_program.setdefault(earning_program(w, pool, as_of), []).append(w.id)
        met = False
        for rule in w.card.pooling:
            partners = pooling_partners(w, rule, pool, as_of)
            if partners and not met:
                met = True
                links.append(
                    PoolingLink(
                        user_card_id=w.id,
                        card_name=w.label,
                        from_program=w.card.program,
                        into_program=rule.pools_into,
                        via_user_card_ids=tuple(p.id for p in partners),
                        household=all(p.member_id != w.member_id for p in partners),
                    )
                )
        if met:
            continue
        for rule in w.card.pooling:
            forced = PoolingRule(rule.pools_into, frozenset({w.card.slug}))
            as_if = replace(w, card=replace(w.card, pooling=(forced, *w.card.pooling)))
            trial = [as_if if c is w else c for c in prepared]
            sim = simulate_prepared(txns, trial, ctx, household, cache)
            opportunities.append(
                PoolingOpportunity(
                    user_card_id=w.id,
                    card_name=w.label,
                    from_program=w.card.program,
                    into_program=rule.pools_into,
                    needs_any=tuple(sorted(rule.requires_any)),
                    household_ok=rule.household,
                    extra_cents=sim.total_cents - base.total_cents,
                )
            )

    pooling_value = base.total_cents - no_pooling.total_cents
    reasons: list[str] = []
    for link in links:
        via = "a household member's card" if link.household else "your other card"
        reasons.append(
            f"{link.card_name} earns {_name(link.into_program, ctx)} instead of "
            f"{_name(link.from_program, ctx)}, thanks to {via}"
        )
    if links:
        reasons.append(f"Pooling adds {format_usd(pooling_value)} a year")
    for o in opportunities:
        who = " (yours or a household member's)" if o.household_ok else ""
        cards = " or ".join(ctx.name(s) for s in o.needs_any)
        reasons.append(
            f"Adding {cards}{who} would make {o.card_name} points "
            f"{_name(o.into_program, ctx)}: {format_usd(o.extra_cents)} a year more"
        )
    return Ecosystem(
        as_of=as_of,
        programs=tuple(
            ProgramHolding(p, _name(p, ctx), tuple(ids)) for p, ids in sorted(by_program.items())
        ),
        links=tuple(links),
        opportunities=tuple(opportunities),
        rewards_cents=base.total_cents,
        pooling_value_cents=pooling_value,
        reasons=tuple(reasons),
    )
