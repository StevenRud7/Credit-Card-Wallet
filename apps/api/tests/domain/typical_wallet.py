"""A typical wallet (6 cards) and a year of ~1,500 transactions, for benchmarks.

Made-up cards shaped like common real ones: a rotating 5% card that pools into a
transferable program, a flat 1.5% card that pools too, a premium dining/grocery card
with a cardmember-year cap, a travel card with portal rates, a 2% card, and a 3% gas card
with a quarterly cap. Transactions are generated deterministically (no randomness).
"""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal

from app.domain.types import (
    Credit,
    CreditFrequency,
    EngineContext,
    Exclusion,
    Fee,
    PoolingRule,
    Program,
    ProgramKind,
    ResetBasis,
    RotatingQuarter,
    SignupBonus,
    Spend,
    Transaction,
    WalletCard,
)
from tests.domain.builders import base, cap, card, rule

D = Decimal
YEAR_START = date(2026, 1, 1)
AS_OF = date(2026, 12, 31)

CATEGORIES: dict[str, str | None] = {
    "dining": None,
    "groceries": None,
    "superstores": None,
    "gas": None,
    "travel": None,
    "airfare": "travel",
    "hotels": "travel",
    "streaming": None,
    "drugstores": None,
    "online_retail": None,
    "other": None,
}


def context() -> EngineContext:
    return EngineContext(
        programs={
            "cash": Program("cash", "Cash back", ProgramKind.CASH, D(1)),
            "ur-cash": Program("ur-cash", "UR cash", ProgramKind.CASH, D(1)),
            "ur": Program("ur", "Ultimate Rewards", ProgramKind.POINTS, D("1.5")),
            "mr": Program("mr", "Membership Rewards", ProgramKind.POINTS, D("1.6")),
            "miles": Program("miles", "Miles", ProgramKind.MILES, D("1.4")),
        },
        category_parents=dict(CATEGORIES),
    )


FLEX = card(
    rule("rotating", 5, cap_group="q5", requires_activation=True),
    rule("category", 3, category="dining"),
    rule("category", 3, category="drugstores"),
    base(),
    caps=(cap("q5", 1500),),
    rotating=tuple(
        RotatingQuarter(2026, q, categories=frozenset(c))
        for q, c in [
            (1, {"groceries"}),
            (2, {"gas", "streaming"}),
            (3, {"dining"}),
            (4, {"online_retail"}),
        ]
    ),
    pooling=(PoolingRule("ur", frozenset({"sapphire"})),),
    slug="flex",
    program="ur-cash",
)
UNLIMITED = card(
    rule("category", 3, category="dining"),
    base("1.5"),
    pooling=(PoolingRule("ur", frozenset({"sapphire"})),),
    slug="unlimited",
    program="ur-cash",
)
GOLD = card(
    rule("category", 4, category="dining"),
    rule("category", 4, category="groceries", cap_group="g4"),
    rule("category", 3, category="airfare"),
    base(),
    caps=(cap("g4", 25000, "cardmember_year"),),
    exclusions=(Exclusion(category="superstores"),),
    fees=(Fee(32500),),
    credits=(Credit("dining", "Dining credit", 1000, CreditFrequency.MONTHLY),),
    slug="gold",
    program="mr",
)
SAPPHIRE = card(
    rule("portal", 5, category="travel"),
    rule("category", 3, category="dining"),
    rule("category", 2, category="travel"),
    base(),
    fees=(Fee(9500),),
    credits=(
        Credit("hotel", "Hotel credit", 5000, CreditFrequency.ANNUAL, ResetBasis.CARDMEMBER_YEAR),
    ),
    signup_bonuses=(SignupBonus(400000, 90, points=60000, program="ur"),),
    slug="sapphire",
    program="ur",
)
DOUBLE = card(base(2), slug="double", program="cash")
GAS = card(
    rule("category", 3, category="gas", cap_group="g3"),
    base(1),
    caps=(cap("g3", 2500, "quarter"),),
    slug="gas3",
    program="cash",
)

TERMS = (FLEX, UNLIMITED, GOLD, SAPPHIRE, DOUBLE, GAS)

# (category, merchant, dollars, every N days, preferred card index)
PATTERN: tuple[tuple[str, str | None, int, int, int], ...] = (
    ("groceries", "kroger", 85, 2, 2),
    ("groceries", "walmart", 60, 7, 4),
    ("dining", None, 32, 1, 2),
    ("dining", "starbucks", 6, 2, 1),
    ("gas", "shell", 45, 5, 5),
    ("streaming", "netflix", 16, 30, 0),
    ("drugstores", "cvs", 24, 10, 0),
    ("online_retail", "amazon", 40, 3, 4),
    ("airfare", None, 420, 45, 3),
    ("hotels", None, 210, 40, 3),
    ("other", None, 55, 4, 4),
    ("dining", "chipotle", 14, 2, 0),
    ("groceries", "trader_joes", 45, 3, 2),
    ("gas", None, 38, 9, 5),
)


def wallet() -> list[WalletCard]:
    return [
        WalletCard(
            id=f"w{i}",
            card=terms,
            opened_on=date(2024, 3, 15),
            activations=frozenset({(2026, q) for q in (1, 2, 3, 4)})
            if terms.rotating
            else frozenset(),
        )
        for i, terms in enumerate(TERMS)
    ]


def transactions() -> list[Transaction]:
    out: list[Transaction] = []
    for p, (category, merchant, dollars, every, card_index) in enumerate(PATTERN):
        day = YEAR_START + timedelta(days=p % every)
        n = 0
        while day <= AS_OF:
            # A little variation, deterministically: +0..9 dollars.
            cents = (dollars + (n * 7 + p) % 10) * 100
            out.append(
                Transaction(
                    id=f"p{p}-{n:03}",
                    spend=Spend(
                        occurred_on=day,
                        amount_cents=cents,
                        category=category,
                        merchant=merchant,
                        merchant_category="superstores" if merchant == "walmart" else None,
                        via_portal=category == "hotels" and n % 2 == 0,
                    ),
                    user_card_id=f"w{card_index}",
                )
            )
            n += 1
            day += timedelta(days=every)
    # A few refunds.
    for k in range(12):
        out.append(
            Transaction(
                id=f"r{k:02}",
                spend=Spend(
                    occurred_on=date(2026, k + 1, 20),
                    amount_cents=-2500,
                    category="online_retail",
                    merchant="amazon",
                ),
                user_card_id="w4",
            )
        )
    return out
