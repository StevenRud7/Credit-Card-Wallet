"""Best card now: rank wallet cards for a merchant/category (PROJECT_BRIEF.md 8.6).

Ranks by dollar value for a nominal spend (default $100), taking into account cap usage
so far this period, rotating activation, exclusions, and pooling. Every ranking comes
with plain-language reasons, e.g. "5x rotating 2026 Q4 category", "activated",
"$420 of $1,500 cap left".

Confirmed codings
  When moderators confirmed how a merchant codes on a specific card (or its network),
  the services pass `category_overrides` (wallet card id -> category). That card is then
  ranked as if the purchase were in that category (the merchant's default category too,
  so a category exclusion doesn't block a confirmed coding). Merchant-specific rules and
  merchant exclusions still apply. Other cards are unaffected.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, replace
from decimal import Decimal

from app.domain.earn import CapLedger, EarnResult, earn, fmt_multiplier
from app.domain.types import EarnMatchType, EngineContext, Spend, WalletCard

DEFAULT_QUERY_CENTS = 100_00


@dataclass(frozen=True, slots=True)
class CardRanking:
    user_card_id: str
    card_name: str
    program: str
    value_cents: Decimal
    # Value per dollar spent, in cents (e.g. 5.0 = "5 cents per dollar" = 5%).
    cents_per_dollar: Decimal
    effective_multiplier: Decimal
    reasons: tuple[str, ...]
    result: EarnResult


def format_usd(cents: int | Decimal) -> str:
    value = Decimal(cents) / 100
    if value == value.to_integral_value():
        return f"${int(value):,}"
    return f"${value:,.2f}"


def explain(result: EarnResult) -> tuple[str, ...]:
    """Plain-language reasons for an earn result (rate, activation, cap room, notes)."""
    reasons: list[str] = []
    if result.segments:
        reasons.append(result.segments[0].label)
    rule = result.top_rule
    if rule is not None and rule.match_type is EarnMatchType.ROTATING and rule.requires_activation:
        reasons.append("activated")
    for status in result.cap_status:
        reasons.append(
            f"{format_usd(status.remaining_cents)} of {format_usd(status.amount_cents)} cap left"
        )
    if len(result.segments) > 1:
        rest = ", ".join(
            f"{format_usd(abs(s.amount_cents))} at {fmt_multiplier(s.multiplier)}x"
            for s in result.segments[1:]
        )
        reasons.append(f"then {rest}")
    reasons.extend(result.notes)
    return tuple(reasons)


def rank_cards(
    spend: Spend,
    wallet: Sequence[WalletCard],
    ctx: EngineContext,
    ledger: CapLedger | None = None,
    household: Sequence[WalletCard] = (),
    *,
    category_overrides: Mapping[str, str] | None = None,
) -> list[CardRanking]:
    """Rank the cards open on `spend.occurred_on`, best first.

    `spend.amount_cents` is the hypothetical purchase size (use DEFAULT_QUERY_CENTS for
    "which card for X?"). `ledger` holds cap usage so far (e.g. from `score(...).ledger`).
    `household` holds other members' cards (they only unlock household pooling).
    `category_overrides` maps a wallet card id to the category the merchant is confirmed
    to code as on that card (see the module docstring).
    """
    if spend.amount_cents <= 0:
        raise ValueError("best-card queries need a positive amount")
    ledger = ledger or CapLedger()
    pool = [*wallet, *household]
    rankings: list[CardRanking] = []
    for wallet_card in wallet:
        if not wallet_card.is_open_on(spend.occurred_on):
            continue
        card_spend = spend
        confirmed: tuple[str, ...] = ()
        coded = (category_overrides or {}).get(wallet_card.id)
        if coded is not None and (coded != spend.category or coded != spend.merchant_category):
            card_spend = replace(spend, category=coded, merchant_category=coded)
            confirmed = (f"Confirmed coding with this card: on {coded}",)
        result = earn(card_spend, wallet_card, pool, ctx, ledger)
        rankings.append(
            CardRanking(
                user_card_id=wallet_card.id,
                card_name=wallet_card.label,
                program=result.program,
                value_cents=result.value_cents,
                cents_per_dollar=result.value_cents * 100 / Decimal(spend.amount_cents),
                effective_multiplier=result.effective_multiplier,
                reasons=confirmed + explain(result),
                result=result,
            )
        )
    rankings.sort(key=lambda r: (-r.value_cents, r.card_name, r.user_card_id))
    return rankings
