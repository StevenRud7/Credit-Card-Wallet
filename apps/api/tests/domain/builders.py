"""Small builders for engine unit tests."""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Any

from app.domain.types import (
    CapGroup,
    CapPeriod,
    CardTerms,
    EarnMatchType,
    EarnRule,
    EngineContext,
    Program,
    ProgramKind,
    Spend,
    WalletCard,
)

D = Decimal
OPEN = date(2025, 1, 1)


def ctx(**overrides: str) -> EngineContext:
    return EngineContext(
        programs={
            "cash": Program("cash", "Cash", ProgramKind.CASH, D(1)),
            "pts": Program("pts", "Points", ProgramKind.POINTS, D("1.5")),
        },
        category_parents={
            "travel": None,
            "airfare": "travel",
            "hotels": "travel",
            "groceries": None,
            "dining": None,
            "gas": None,
            "superstores": None,
        },
        cpp_overrides={k: D(v) for k, v in overrides.items()},
    )


def rule(kind: str, multiplier: str | int, **kw: Any) -> EarnRule:
    return EarnRule(match_type=EarnMatchType(kind), multiplier=D(str(multiplier)), **kw)


def base(multiplier: str | int = 1) -> EarnRule:
    return rule("base", multiplier)


def card(
    *rules: EarnRule,
    slug: str = "c",
    program: str = "cash",
    caps: tuple[CapGroup, ...] = (),
    **kw: Any,
) -> CardTerms:
    return CardTerms(
        slug=slug, name=slug.title(), program=program, earn_rules=rules, cap_groups=caps, **kw
    )


def cap(key: str, dollars: int, period: str = "quarter", after: str | int = 1) -> CapGroup:
    return CapGroup(key, dollars * 100, CapPeriod(period), D(str(after)))


def wallet_card(terms: CardTerms, id_: str = "w", opened: date = OPEN, **kw: Any) -> WalletCard:
    return WalletCard(id=id_, card=terms, opened_on=opened, **kw)


def spend(on: date, dollars: int | str, category: str = "groceries", **kw: Any) -> Spend:
    cents = int(D(str(dollars)) * 100)
    return Spend(occurred_on=on, amount_cents=cents, category=category, **kw)
