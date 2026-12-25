"""Effective earn rate for (card, spend): rule selection, exclusions, caps, pooling.

Rule selection (PROJECT_BRIEF.md 8.2)
  1. Keep rules in effect on the spend date.
  2. Keep rules that match: merchant > portal > rotating/choice (only if activated /
     selected) > category > base. Category rules also match child categories.
  3. Exclusions remove category/rotating/choice matches. A merchant-specific rule that
     names the merchant still applies (it is more specific than the exclusion).
  4. Candidates are tried in precedence order (ties: higher multiplier first).

Caps (8.3)
  Each cap group tracks, per card and per period, the TOTAL spend routed to it
  (bonus + overflow). Spend first fills the remaining room at the rule's rate; the
  overflow continues to the next candidate, earning at least the group's
  `rate_after_cap`. So a single transaction that crosses a cap is split, and spend
  beyond a rotating 5% cap still earns another applicable rate (e.g. 3x dining).

Refunds (8.5)
  Negative amounts "unspend" in reverse (LIFO): overflow is reversed first, then bonus
  room is given back. A purchase followed by its full refund nets exactly zero.

Pooling (8.4)
  If the wallet holds a qualifying open card on the spend date, points are earned in the
  pooled program (e.g. Freedom cash back -> transferable Ultimate Rewards). The
  qualifying card must be the same household member's, unless the rule allows household
  pooling (then another member's card counts too).
"""

from __future__ import annotations

from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass, field, replace
from datetime import date
from decimal import Decimal

from app.domain.periods import add_months, period_start, quarter_of
from app.domain.types import (
    CapGroup,
    CardTerms,
    EarnMatchType,
    EarnRule,
    EngineContext,
    PoolingRule,
    RotatingQuarter,
    Spend,
    WalletCard,
    in_effect,
)
from app.domain.valuation import points_for, points_value_cents

PRECEDENCE: dict[EarnMatchType, int] = {
    EarnMatchType.MERCHANT: 5,
    EarnMatchType.PORTAL: 4,
    EarnMatchType.ROTATING: 3,
    EarnMatchType.CHOICE: 3,
    EarnMatchType.CATEGORY: 2,
    EarnMatchType.BASE: 1,
}

# (user_card_id, cap group key, period start)
CapKey = tuple[str, str, date]


class CapLedger:
    """Spend routed to each cap group per card and period (mutable, copyable)."""

    def __init__(self, used: Mapping[CapKey, int] | None = None) -> None:
        self._used: dict[CapKey, int] = dict(used or {})

    def used(self, key: CapKey) -> int:
        return self._used.get(key, 0)

    def apply(self, deltas: Iterable[tuple[CapKey, int]]) -> None:
        for key, delta in deltas:
            self._used[key] = max(0, self._used.get(key, 0) + delta)

    def copy(self) -> CapLedger:
        return CapLedger(self._used)

    def snapshot(self) -> dict[CapKey, int]:
        return dict(self._used)


@dataclass(frozen=True, slots=True)
class Candidate:
    rule: EarnRule
    cap: CapGroup | None
    label: str

    @property
    def sort_key(self) -> tuple[int, Decimal]:
        return (-PRECEDENCE[self.rule.match_type], -self.rule.multiplier)


@dataclass(frozen=True, slots=True)
class Segment:
    amount_cents: int  # signed: negative for refunds
    multiplier: Decimal
    label: str
    cap_key: CapKey | None = None


@dataclass(frozen=True, slots=True)
class CapStatus:
    """Cap room BEFORE this spend, for explanations ("$420 of $1,500 cap left")."""

    key: CapKey
    amount_cents: int
    used_cents: int

    @property
    def remaining_cents(self) -> int:
        return max(0, self.amount_cents - self.used_cents)


@dataclass(frozen=True, slots=True)
class EarnResult:
    user_card_id: str
    program: str
    points: Decimal
    value_cents: Decimal
    segments: tuple[Segment, ...]
    cap_deltas: tuple[tuple[CapKey, int], ...] = ()
    cap_status: tuple[CapStatus, ...] = ()
    # Human-readable notes: activation missing, exclusions, pooling.
    notes: tuple[str, ...] = ()
    top_rule: EarnRule | None = None

    @property
    def effective_multiplier(self) -> Decimal:
        total = sum((s.amount_cents for s in self.segments), 0)
        if total == 0:
            return Decimal(0)
        return self.points * 100 / Decimal(total)


@dataclass(slots=True)
class _Allocation:
    segments: list[Segment] = field(default_factory=list)
    deltas: dict[CapKey, int] = field(default_factory=dict)


# ---------------------------------------------------------------- helpers


def fmt_multiplier(value: Decimal) -> str:
    text = format(value.normalize(), "f")
    return text


def category_lineage(category: str, ctx: EngineContext) -> frozenset[str]:
    """The category and all its ancestors (memoized on the context)."""
    cached = ctx.lineage_memo.get(category)
    if cached is not None:
        return cached
    seen: list[str] = []
    current: str | None = category
    while current is not None and current not in seen:
        seen.append(current)
        current = ctx.category_parents.get(current)
    lineage = frozenset(seen)
    ctx.lineage_memo[category] = lineage
    return lineage


def _spend_categories(spend: Spend, ctx: EngineContext) -> frozenset[str]:
    return category_lineage(spend.category, ctx)


def _excluded(card: CardTerms, spend: Spend, ctx: EngineContext) -> str | None:
    """Return the exclusion note if the spend is excluded from bonus categories."""
    lineage = _spend_categories(spend, ctx)
    if spend.merchant_category:
        lineage |= category_lineage(spend.merchant_category, ctx)
    for exc in card.exclusions:
        if (exc.merchant and exc.merchant == spend.merchant) or (
            exc.category and exc.category in lineage
        ):
            target = exc.merchant or exc.category
            return exc.note or f"{card.name} bonus categories exclude {target}"
    return None


def _cap_by_key(card: CardTerms, key: str, on: date) -> CapGroup:
    for cap in card.cap_groups:
        if cap.key == key and in_effect(cap.valid_from, cap.valid_to, on):
            return cap
    raise ValueError(f"{card.slug}: cap group {key!r} not in effect on {on}")


def _rotating_quarter(card: CardTerms, on: date) -> RotatingQuarter | None:
    q = quarter_of(on)
    for rq in card.rotating:
        if rq.year == on.year and rq.quarter == q:
            return rq
    return None


def activation_needed(rule: EarnRule, rq: RotatingQuarter) -> bool:
    """Whether a rotating quarter earns its rate only once activated: the user's own
    quarter terms decide when they say so, else the card's rotating rule."""
    return (
        rq.requires_activation if rq.requires_activation is not None else rule.requires_activation
    )


def _label(rule: EarnRule, detail: str) -> str:
    mine = " (your edit)" if rule.user_defined else ""
    return f"{fmt_multiplier(rule.multiplier)}x {detail}{mine}"


@dataclass(slots=True)
class _MatchInput:
    wallet_card: WalletCard
    spend: Spend
    lineage: frozenset[str]
    exclusion: str | None
    notes: list[str]

    def blocked_by_exclusion(self) -> bool:
        if self.exclusion:
            self.notes.append(self.exclusion)
            return True
        return False


# A matcher returns (label detail, cap-group key override) if the rule applies, else None.
type _Matched = tuple[str, str | None] | None


def _match_base(rule: EarnRule, m: _MatchInput) -> _Matched:
    return ("base rate", None)


def _match_merchant(rule: EarnRule, m: _MatchInput) -> _Matched:
    if rule.merchant is not None and rule.merchant == m.spend.merchant:
        return (f"at {rule.merchant}", None)
    return None


def _match_portal(rule: EarnRule, m: _MatchInput) -> _Matched:
    if m.spend.via_portal and (rule.category is None or rule.category in m.lineage):
        return ("via the issuer's portal", None)
    return None


def _match_category(rule: EarnRule, m: _MatchInput) -> _Matched:
    if rule.category is None or rule.category not in m.lineage or m.blocked_by_exclusion():
        return None
    return (f"on {rule.category}", None)


def _match_rotating(rule: EarnRule, m: _MatchInput) -> _Matched:
    rq = _rotating_quarter(m.wallet_card.card, m.spend.occurred_on)
    if rq is None:
        return None
    by_merchant = m.spend.merchant is not None and m.spend.merchant in rq.merchants
    if not (rq.categories & m.lineage or by_merchant) or m.blocked_by_exclusion():
        return None
    if activation_needed(rule, rq) and (rq.year, rq.quarter) not in m.wallet_card.activations:
        rate = rq.multiplier if rq.multiplier is not None else rule.multiplier
        m.notes.append(
            f"Activate {rq.year} Q{rq.quarter} on {m.wallet_card.label} "
            f"to earn {fmt_multiplier(rate)}x here"
        )
        return None
    return (f"rotating {rq.year} Q{rq.quarter} category", rq.cap_group)


def _match_choice(rule: EarnRule, m: _MatchInput) -> _Matched:
    chosen = {
        sel.category
        for sel in m.wallet_card.choice_selections
        if in_effect(sel.valid_from, sel.valid_to, m.spend.occurred_on)
    }
    hit = chosen & m.lineage
    # A choice rule with a category only applies when that category is the pick (e.g.
    # Bilt Obsidian: 3x grocery has a $25,000 cap, 3x dining doesn't).
    if rule.category is not None and rule.category not in m.lineage:
        return None
    if not hit or m.blocked_by_exclusion():
        return None
    if m.wallet_card.card.auto_choice:
        return (f"on top category this cycle ({min(hit)})", None)
    return (f"on chosen category {min(hit)}", None)


_MATCHERS: dict[EarnMatchType, Callable[[EarnRule, _MatchInput], _Matched]] = {
    EarnMatchType.BASE: _match_base,
    EarnMatchType.MERCHANT: _match_merchant,
    EarnMatchType.PORTAL: _match_portal,
    EarnMatchType.CATEGORY: _match_category,
    EarnMatchType.ROTATING: _match_rotating,
    EarnMatchType.CHOICE: _match_choice,
}


def ratio_multiplier(rule: EarnRule, wallet_card: WalletCard, spend: Spend) -> tuple[Decimal, str]:
    """The tier rate for a spend-ratio rule, and a label detail.

    Ratio = the card's other spend this cycle / its spend in the rule's category this
    cycle. A purchase that isn't on the card yet (a what-if) counts as that category's
    spend, so `max(recorded, this purchase)`.
    """
    start = spend.occurred_on.replace(day=1)
    other, target = wallet_card.cycle_spend.get((rule.category or "", start), (0, 0))
    base = max(target, abs(spend.amount_cents))
    ratio = Decimal(other) * 100 / Decimal(base) if base else Decimal(0)
    rate = Decimal(0)
    for min_pct, multiplier in sorted(rule.ratio_tiers):
        if ratio >= min_pct:
            rate = multiplier
    pct = ratio.quantize(Decimal(1))
    return rate, f"on {rule.category} (other spend this cycle: {pct}% of it)"


def candidates_for(
    wallet_card: WalletCard, spend: Spend, ctx: EngineContext
) -> tuple[list[Candidate], list[str]]:
    """Applicable rules for this spend (sorted by precedence) and explanatory notes."""
    card = wallet_card.card
    on = spend.occurred_on
    m = _MatchInput(
        wallet_card=wallet_card,
        spend=spend,
        lineage=_spend_categories(spend, ctx),
        exclusion=_excluded(card, spend, ctx),
        notes=[],
    )
    found: list[Candidate] = []
    for rule in card.earn_rules:
        if not in_effect(rule.valid_from, rule.valid_to, on):
            continue
        if rule.portal_only and not spend.via_portal:
            continue
        if rule.apple_pay_only and not (
            wallet_card.pays_with_apple_pay if spend.apple_pay is None else spend.apple_pay
        ):
            continue
        if rule.apple_pay_only and (bill := m.lineage & ctx.no_apple_pay):
            # Bills (utilities, insurance, rent...) are paid by bank transfer, autopay or
            # card number, not Apple Pay: the card's non-Apple Pay rate applies.
            m.notes.append(f"Apple Pay usually isn't possible for {ctx.name(min(bill))}")
            continue
        if rule.intro_months is not None and on >= add_months(
            wallet_card.opened_on, rule.intro_months
        ):
            continue  # the intro period is over
        if rule.min_transaction_cents is not None and abs(spend.amount_cents) < (
            rule.min_transaction_cents
        ):
            continue
        matched = _MATCHERS[rule.match_type](rule, m)
        if matched is None:
            continue
        detail, cap_override = matched
        applied = rule
        if rule.match_type is EarnMatchType.ROTATING:
            rq = _rotating_quarter(card, on)
            if rq is not None and rq.multiplier is not None:
                applied = replace(
                    rule,
                    multiplier=rq.multiplier,
                    user_defined=rule.user_defined or rq.user_defined,
                )
        if rule.ratio_tiers:
            rate, detail = ratio_multiplier(rule, wallet_card, spend)
            applied = replace(rule, multiplier=rate)
        cap_key = cap_override or rule.cap_group
        cap = _cap_by_key(card, cap_key, on) if cap_key else None
        found.append(Candidate(applied, cap, _label(applied, detail)))

    found.sort(key=lambda c: c.sort_key)
    return found, list(dict.fromkeys(m.notes))


def _cap_key(wallet_card: WalletCard, cap: CapGroup, on: date) -> CapKey:
    return (wallet_card.id, cap.key, period_start(cap.period, on, wallet_card.opened_on))


def _allocate(
    amount: int,
    candidates: Sequence[Candidate],
    wallet_card: WalletCard,
    on: date,
    ledger: CapLedger,
) -> _Allocation:
    """Route |amount| through the candidates. Negative amounts unspend (refunds)."""
    sign = 1 if amount >= 0 else -1
    remaining = abs(amount)
    floor = Decimal(0)
    alloc = _Allocation()

    def add(part: int, multiplier: Decimal, label: str, key: CapKey | None = None) -> None:
        if part > 0:
            alloc.segments.append(Segment(sign * part, multiplier, label, key))

    for cand in candidates:
        if remaining == 0:
            break
        rate = max(cand.rule.multiplier, floor)
        if cand.cap is None:
            add(remaining, rate, cand.label)
            remaining = 0
            break
        key = _cap_key(wallet_card, cand.cap, on)
        if key in alloc.deltas:
            # A shared cap already handled by a higher-precedence rule in this spend.
            continue
        used = ledger.used(key)
        if sign > 0:
            bonus = min(max(0, cand.cap.amount_cents - used), remaining)
            add(bonus, rate, cand.label, key)
            # Everything routed here counts toward the group (bonus + overflow).
            alloc.deltas[key] = alloc.deltas.get(key, 0) + remaining
            remaining -= bonus
        else:
            overflow_now = max(0, used - cand.cap.amount_cents)
            over_part = min(remaining, overflow_now)
            bonus_part = min(remaining - over_part, used, cand.cap.amount_cents)
            add(bonus_part, rate, cand.label, key)
            alloc.deltas[key] = alloc.deltas.get(key, 0) - (over_part + bonus_part)
            remaining -= bonus_part
        if remaining > 0:
            floor = max(floor, cand.cap.rate_after_cap)

    if remaining > 0:
        add(remaining, floor, f"{fmt_multiplier(floor)}x after cap")
    return alloc


def pooling_partners(
    wallet_card: WalletCard, rule: PoolingRule, wallet: Sequence[WalletCard], on: date
) -> list[WalletCard]:
    """Open cards in `wallet` that satisfy `rule` for `wallet_card` on `on`.

    A qualifying card must be held by the same household member (two `None` member ids
    are the same member), unless the rule allows household pooling.
    """
    return [
        w
        for w in wallet
        if w.card.slug in rule.requires_any
        and w.is_open_on(on)
        and (rule.household or w.member_id == wallet_card.member_id)
    ]


def earning_program(wallet_card: WalletCard, wallet: Sequence[WalletCard], on: date) -> str:
    """The program points land in, after pooling (8.4).

    `wallet` is every card that can unlock pooling: the member's own cards, plus other
    household members' cards when a rule allows household pooling.
    """
    for rule in wallet_card.card.pooling:
        if pooling_partners(wallet_card, rule, wallet, on):
            return rule.pools_into
    return wallet_card.card.program


def earn(
    spend: Spend,
    wallet_card: WalletCard,
    wallet: Sequence[WalletCard],
    ctx: EngineContext,
    ledger: CapLedger,
    *,
    matched: tuple[list[Candidate], list[str]] | None = None,
) -> EarnResult:
    """What `wallet_card` earns for `spend`, given cap usage in `ledger`.

    Pure: the ledger is NOT modified. Callers commit with `ledger.apply(result.cap_deltas)`.
    `matched` is `candidates_for(wallet_card, spend, ctx)` when the caller already has it
    (simulations reuse it across wallets); it is not modified.
    """
    on = spend.occurred_on
    candidates, found_notes = matched or candidates_for(wallet_card, spend, ctx)
    notes = list(found_notes)
    alloc = _allocate(spend.amount_cents, candidates, wallet_card, on, ledger)

    program = earning_program(wallet_card, wallet, on)
    if program != wallet_card.card.program:
        notes.append(f"Earns {ctx.programs[program].name} (points pooled)")

    points = sum((points_for(s.amount_cents, s.multiplier) for s in alloc.segments), Decimal(0))
    statuses: dict[CapKey, CapStatus] = {}
    for cand in candidates:
        if cand.cap is not None:
            key = _cap_key(wallet_card, cand.cap, on)
            statuses.setdefault(key, CapStatus(key, cand.cap.amount_cents, ledger.used(key)))
    return EarnResult(
        user_card_id=wallet_card.id,
        program=program,
        points=points,
        value_cents=points_value_cents(points, program, ctx),
        segments=tuple(alloc.segments),
        cap_deltas=tuple(alloc.deltas.items()),
        cap_status=tuple(statuses.values()),
        notes=tuple(notes),
        top_rule=candidates[0].rule if candidates else None,
    )
