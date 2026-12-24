"""Candidate values for the planner, from fit (fit.py), with planned cards in the wallet.

`fit_valuer` returns a `schedule.Valuer`: given the slugs picked so far, it values every
other candidate with `fit` against the wallet plus the picked cards (as steady-state
hypothetical cards held by the member), so a card that overlaps a planned one is worth
less. Results are memoized per picked tuple.

Spending is the 12 months ending on `as_of` (or a spending profile). When the spending
covers less than a year, `spend_scale` scales the yearly spend and the marginal rewards
up to a year (at least 30 days are assumed, so a single day of spending doesn't explode).
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from app.domain.credits import DEFAULT_USAGE_PCT
from app.domain.fit import analysis_period, fit, period_transactions
from app.domain.planner.schedule import BonusOffer, CandidateValue, Valuer
from app.domain.simulate import hypothetical_card
from app.domain.types import (
    CardTerms,
    EngineContext,
    SignupBonus,
    Spend,
    Transaction,
    WalletCard,
    in_effect,
)

MIN_COVERED_DAYS = 30


def bonus_on(terms: CardTerms, on: date) -> SignupBonus | None:
    return next((b for b in terms.signup_bonuses if in_effect(b.valid_from, b.valid_to, on)), None)


@dataclass(frozen=True, slots=True)
class Spending:
    # Purchases (refunds excluded) in the period, scaled to a year.
    yearly_cents: int
    # Factor that turns the period's values into yearly ones (1 = a full year).
    scale: Decimal


def yearly_spending(
    transactions: Iterable[Transaction] | None,
    profile: Mapping[str, int] | None,
    as_of: date,
) -> Spending:
    """Projected yearly purchases (see the module docstring)."""
    txns = period_transactions(transactions, profile, as_of)
    purchases = [t for t in txns if t.spend.amount_cents > 0]
    total = sum(t.spend.amount_cents for t in purchases)
    if profile is not None or not purchases:
        return Spending(total, Decimal(1))
    start, end = analysis_period(as_of)
    first = min(t.spend.occurred_on for t in purchases)
    full = (end - start).days + 1
    covered = max((end - first).days + 1, MIN_COVERED_DAYS)
    if covered >= full:
        return Spending(total, Decimal(1))
    scale = Decimal(full) / Decimal(covered)
    return Spending(int(Decimal(total) * scale), scale)


def fit_valuer(
    candidates: Mapping[str, CardTerms],
    wallet: Sequence[WalletCard],
    ctx: EngineContext,
    as_of: date,
    *,
    member_id: str | None,
    transactions: Iterable[Transaction] | None = None,
    profile: Mapping[str, int] | None = None,
    household: Sequence[WalletCard] = (),
    usage_pct: Decimal = DEFAULT_USAGE_PCT,
    scale: Decimal = Decimal(1),
    revalue_top: int | None = None,
) -> Valuer:
    """A memoized valuer over `candidates` (slug -> terms). `wallet` holds every card the
    values are measured against; candidates and picks belong to `member_id`.

    With `revalue_top`, only that many candidates (the most valuable before any pick) are
    valued again once cards are planned; the rest keep their first values (for speed)."""
    period = period_transactions(transactions, profile, as_of)
    start, _ = analysis_period(as_of)
    memo: dict[tuple[str, ...], dict[str, CandidateValue]] = {}

    def values(picked: tuple[str, ...]) -> Mapping[str, CandidateValue]:
        if picked in memo:
            return memo[picked]
        planned = [
            hypothetical_card(
                candidates[slug], f"planned-{i}-{slug}", start, period, ctx, member_id=member_id
            )
            for i, slug in enumerate(picked)
        ]
        cards = [*wallet, *planned]
        out: dict[str, CandidateValue] = {}
        first = memo.get(())
        top = None
        if first is not None and revalue_top is not None:
            ranked = sorted(first, key=lambda k: (-_upper(first[k]), k))
            top = set(ranked[:revalue_top])
        for slug, terms in candidates.items():
            if slug in picked:
                continue
            if first is not None and top is not None and slug not in top:
                out[slug] = first[slug]
                continue
            f = fit(
                terms,
                cards,
                ctx,
                as_of,
                transactions=None if profile is not None else period,
                profile=profile,
                household=household,
                usage_pct=usage_pct,
                member_id=member_id,
                highlight_scale=scale,
            )
            bonus = bonus_on(terms, as_of)
            out[slug] = CandidateValue(
                marginal_rewards_cents=f.marginal_rewards_cents * scale,
                annual_fee_cents=f.annual_fee_cents,
                first_year_fee_cents=f.first_year_fee_cents,
                benefits_cents=f.benefits_cents,
                bonus=(
                    None
                    if bonus is None
                    else BonusOffer(f.signup_bonus_cents, bonus.min_spend_cents, bonus.window_days)
                ),
                highlights=f.highlights[:2],
            )
        memo[picked] = out
        return out

    return values


def _upper(value: CandidateValue) -> Decimal:
    bonus = value.bonus.value_cents if value.bonus else Decimal(0)
    return value.marginal_rewards_cents - value.first_year_fee_cents + value.benefits_cents + bonus


type _Key = tuple[int, int, str, str | None, str | None, bool, str | None]


def compact(transactions: Iterable[Transaction]) -> list[Transaction]:
    """Purchases merged per (month, category, merchant, merchant category, portal, card),
    dated on the group's first day of spending; refunds stay as they are. Makes planner
    valuations fast on a year of spending. Per-purchase minimums (e.g. "over $150") and
    the order of purchases inside a month are approximated."""
    groups: dict[_Key, tuple[date, int]] = {}
    out: list[Transaction] = []
    for t in transactions:
        s = t.spend
        if s.amount_cents <= 0:
            out.append(t)
            continue
        key = (
            s.occurred_on.year,
            s.occurred_on.month,
            s.category,
            s.merchant,
            s.merchant_category,
            s.via_portal,
            t.user_card_id,
        )
        on, total = groups.get(key, (s.occurred_on, 0))
        groups[key] = (min(on, s.occurred_on), total + s.amount_cents)
    for i, (key, (on, total)) in enumerate(sorted(groups.items(), key=lambda kv: str(kv[0]))):
        _, _, category, merchant, merchant_category, portal, card = key
        out.append(
            Transaction(
                id=f"compact-{i}",
                spend=Spend(
                    on,
                    total,
                    category,
                    merchant=merchant,
                    merchant_category=merchant_category,
                    via_portal=portal,
                ),
                user_card_id=card,
            )
        )
    return out
