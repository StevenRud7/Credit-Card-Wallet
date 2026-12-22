"""Coverage: how a member's cards overlap, where they leave gaps, and which never win.

For each category, every open wallet card is valued per $1 spent (cents per dollar) with
`rank_cards` semantics on a nominal `DEFAULT_QUERY_CENTS` purchase on `on`: point values
(with the user's overrides), pooling (household cards only unlock it), exclusions,
rotating activation, choice picks and cap room left in `ledger`.

Per category:
- leaders: the best card and every card within `OVERLAP_TOLERANCE` of it;
- overlap: two or more leaders (the cards cover the same ground);
- gap: no card earns anything, or the best earns under `GAP_THRESHOLD` per $1 (a
  strong catch-all card, e.g. 2% everywhere, covers a category: `base_only` tells the UI
  it is "via your catch-all card");
- gain: the best card's edge over the runner-up per $1, and over `spend_cents` (the
  member's spending in the category, when given).

The summary lists the top categories by spend, the overlaps, the gaps, and the cards that
lead no category ("redundant"; a fee makes that worth a look), with plain-language reasons.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from app.domain.best_card import DEFAULT_QUERY_CENTS, format_usd, rank_cards
from app.domain.earn import CapLedger
from app.domain.fees import ongoing_fee_cents
from app.domain.types import EarnMatchType, EngineContext, Spend, WalletCard

# Cents per dollar: cards within this of the best count as covering the category too.
OVERLAP_TOLERANCE = Decimal("0.05")
# Cents per dollar: a best card earning less than this leaves a gap.
GAP_THRESHOLD = Decimal("1.5")
TOP_CATEGORIES = 5


@dataclass(frozen=True, slots=True)
class CardValue:
    user_card_id: str
    card_name: str
    program: str
    cents_per_dollar: Decimal
    effective_multiplier: Decimal
    # The best rule this card has here is its base (everywhere) rate.
    base_only: bool
    reasons: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class CategoryCoverage:
    category: str
    # The member's spending in the category (0 when unknown).
    spend_cents: int
    # Open cards, best first.
    cards: tuple[CardValue, ...]
    # The best card and every card within OVERLAP_TOLERANCE of it.
    leaders: tuple[str, ...]
    runner_up: CardValue | None
    overlap: bool
    gap: bool
    # Best minus runner-up per $1 (the best's own value with a single card).
    gain_cents_per_dollar: Decimal
    # That edge over `spend_cents`.
    gain_cents: Decimal

    @property
    def best(self) -> CardValue | None:
        return self.cards[0] if self.cards else None


@dataclass(frozen=True, slots=True)
class RedundantCard:
    user_card_id: str
    card_name: str
    annual_fee_cents: int


@dataclass(frozen=True, slots=True)
class Coverage:
    as_of: date
    # In order of spend (most first), then the order given.
    categories: tuple[CategoryCoverage, ...]
    top: tuple[str, ...]
    overlaps: tuple[str, ...]
    gaps: tuple[str, ...]
    redundant: tuple[RedundantCard, ...]
    reasons: tuple[str, ...]


def _cpd(value: Decimal) -> str:
    """Cents per dollar for reasons: '3', '1.5', '0.75'."""
    q = value.quantize(Decimal("0.01"))
    return format(q.normalize(), "f") + "¢"


def _category(
    category: str,
    spend_cents: int,
    *,
    wallet: Sequence[WalletCard],
    ctx: EngineContext,
    on: date,
    ledger: CapLedger,
    household: Sequence[WalletCard],
) -> CategoryCoverage:
    spend = Spend(occurred_on=on, amount_cents=DEFAULT_QUERY_CENTS, category=category)
    rankings = rank_cards(spend, wallet, ctx, ledger, household)
    cards = tuple(
        CardValue(
            user_card_id=r.user_card_id,
            card_name=r.card_name,
            program=r.program,
            cents_per_dollar=r.cents_per_dollar,
            effective_multiplier=r.effective_multiplier,
            base_only=r.result.top_rule is None
            or r.result.top_rule.match_type is EarnMatchType.BASE,
            reasons=r.reasons,
        )
        for r in rankings
    )
    if not cards:
        return CategoryCoverage(
            category, spend_cents, (), (), None, False, True, Decimal(0), Decimal(0)
        )
    top = cards[0].cents_per_dollar
    leaders = tuple(
        c.user_card_id for c in cards if top > 0 and top - c.cents_per_dollar <= OVERLAP_TOLERANCE
    )
    runner_up = cards[1] if len(cards) > 1 else None
    gain = top - (runner_up.cents_per_dollar if runner_up else Decimal(0))
    return CategoryCoverage(
        category=category,
        spend_cents=spend_cents,
        cards=cards,
        leaders=leaders,
        runner_up=runner_up,
        overlap=len(leaders) >= 2,
        gap=top <= 0 or top < GAP_THRESHOLD,
        gain_cents_per_dollar=gain,
        gain_cents=gain * spend_cents / 100,
    )


def _listing(labels: Sequence[str], most: int = 4) -> str:
    """'A', 'A and B', 'A, B and C', 'A, B, C, D and 3 more'."""
    if len(labels) > most:
        return f"{', '.join(labels[:most])} and {len(labels) - most} more"
    if len(labels) <= 1:
        return "".join(labels)
    return f"{', '.join(labels[:-1])} and {labels[-1]}"


def _reasons(
    rows: Sequence[CategoryCoverage],
    top: Sequence[str],
    redundant: Sequence[RedundantCard],
    names: Mapping[str, str],
    ctx: EngineContext,
) -> tuple[str, ...]:
    out: list[str] = []
    by_slug = {r.category: r for r in rows}
    for slug in top:
        row = by_slug[slug]
        best = row.best
        if best is None or best.cents_per_dollar <= 0:
            continue
        line = f"{ctx.name(slug)}: use {best.card_name} ({_cpd(best.cents_per_dollar)} per $1)"
        if row.runner_up is not None and not row.overlap and row.gain_cents >= 1:
            line += (
                f", {format_usd(row.gain_cents.quantize(Decimal(1)))} a year more than "
                f"{row.runner_up.card_name}"
            )
        out.append(line)

    # Grouped by the cards involved: two flat-rate cards overlap almost everywhere.
    groups: dict[tuple[str, ...], list[str]] = {}
    for row in rows:
        if row.overlap:
            key = tuple(sorted(row.leaders, key=lambda i: (names[i], i)))
            groups.setdefault(key, []).append(ctx.name(row.category))
    for ids, labels in groups.items():
        out.append(f"{_listing([names[i] for i in ids])} overlap on {_listing(labels)}")

    gaps = [ctx.name(r.category) for r in rows if r.gap]
    if gaps:
        out.append(
            f"Gaps: none of your cards earns {_cpd(GAP_THRESHOLD)} per $1 or more on "
            f"{_listing(gaps)}"
        )
    for card in redundant:
        if card.annual_fee_cents > 0:
            out.append(
                f"{card.card_name} isn't your best card in any category and costs "
                f"{format_usd(card.annual_fee_cents)} a year: check that its perks are worth it"
            )
        else:
            out.append(
                f"{card.card_name} isn't your best card in any category (it has no annual fee)"
            )
    return tuple(out)


def coverage(
    wallet: Sequence[WalletCard],
    ctx: EngineContext,
    on: date,
    categories: Sequence[str],
    *,
    spend: Mapping[str, int] | None = None,
    ledger: CapLedger | None = None,
    household: Sequence[WalletCard] = (),
) -> Coverage:
    """Coverage of `categories` by the wallet's open cards on `on` (module docstring).

    `spend` maps a category to the member's spending in it (cents) and orders the result;
    `ledger` holds cap usage so far; `household` holds other members' cards (pooling only).
    """
    spend = spend or {}
    ledger = ledger or CapLedger()
    order = {c: i for i, c in enumerate(dict.fromkeys(categories))}
    ordered = sorted(order, key=lambda c: (-spend.get(c, 0), order[c]))
    rows = tuple(
        _category(
            c,
            max(spend.get(c, 0), 0),
            wallet=wallet,
            ctx=ctx,
            on=on,
            ledger=ledger,
            household=household,
        )
        for c in ordered
    )

    open_cards = [w for w in wallet if w.is_open_on(on)]
    names = {w.id: w.label for w in open_cards}
    leading = {i for row in rows for i in row.leaders}
    redundant = tuple(
        RedundantCard(w.id, w.label, ongoing_fee_cents(w.card, on))
        for w in open_cards
        if w.id not in leading
    )
    top = tuple(r.category for r in rows if r.spend_cents > 0)[:TOP_CATEGORIES]
    return Coverage(
        as_of=on,
        categories=rows,
        top=top,
        overlaps=tuple(r.category for r in rows if r.overlap),
        gaps=tuple(r.category for r in rows if r.gap),
        redundant=redundant,
        reasons=_reasons(rows, top, redundant, names, ctx) if open_cards else (),
    )
