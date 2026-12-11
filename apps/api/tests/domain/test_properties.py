"""Property tests (hypothesis) for scoring (PROJECT_BRIEF.md 8, testing requirements).

- missed >= 0 and optimal >= earned for every transaction
- totals equal the sum of per-transaction values
- results don't depend on the order transactions are passed in
- spending then fully refunding within one period nets to zero
"""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal

from hypothesis import given, settings
from hypothesis import strategies as st

from app.domain.earn import CapLedger, earn
from app.domain.scoring import score
from app.domain.types import Exclusion, PoolingRule, RotatingQuarter, Transaction, WalletCard
from tests.domain.builders import base, cap, card, ctx, rule, spend, wallet_card

START = date(2026, 1, 1)
CATEGORIES = ["groceries", "dining", "gas", "airfare", "hotels", "superstores"]
MERCHANTS = [None, "costco", "walmart", "amazon"]

TERMS = [
    card(
        rule("rotating", 5, cap_group="q", requires_activation=True),
        rule("category", 3, category="dining"),
        base(),
        caps=(cap("q", 1500),),
        rotating=tuple(
            RotatingQuarter(2026, q, categories=frozenset({c}))
            for q, c in [(1, "groceries"), (2, "gas"), (3, "dining"), (4, "groceries")]
        ),
        slug="flex",
    ),
    card(
        rule("category", 6, category="groceries", cap_group="y"),
        rule("category", 3, category="gas"),
        base(),
        caps=(cap("y", 6000, "cardmember_year"),),
        exclusions=(Exclusion(category="superstores"),),
        slug="grocer",
    ),
    card(
        rule("category", 4, category="dining"),
        rule("merchant", 2, merchant="costco"),
        rule("portal", 5, category="travel"),
        rule("category", 2, category="travel"),
        base(),
        slug="travel",
        program="pts",
    ),
    card(base("1.5"), slug="flat", pooling=(PoolingRule("pts", frozenset({"travel"})),)),
]


@st.composite
def wallets(draw: st.DrawFn) -> list[WalletCard]:
    chosen = draw(st.lists(st.sampled_from(range(len(TERMS))), min_size=1, max_size=4, unique=True))
    out = []
    for i in chosen:
        opened = START + timedelta(days=draw(st.integers(0, 200)))
        closed = draw(st.one_of(st.none(), st.integers(201, 400)))
        out.append(
            wallet_card(
                TERMS[i],
                f"w{i}",
                opened=opened,
                closed_on=START + timedelta(days=closed) if closed else None,
                activations=frozenset({(2026, q) for q in draw(st.sets(st.integers(1, 4)))}),
            )
        )
    return out


@st.composite
def scenarios(draw: st.DrawFn) -> tuple[list[WalletCard], list[Transaction]]:
    wallet = draw(wallets())
    ids = [w.id for w in wallet] + [None]
    txns = []
    for n in range(draw(st.integers(0, 25))):
        amount = draw(st.integers(-50_000, 300_000).filter(lambda a: a != 0))
        txns.append(
            Transaction(
                id=f"t{n}",
                spend=spend(
                    START + timedelta(days=draw(st.integers(0, 365))),
                    str(amount / 100),
                    draw(st.sampled_from(CATEGORIES)),
                    merchant=draw(st.sampled_from(MERCHANTS)),
                    via_portal=draw(st.booleans()),
                ),
                user_card_id=draw(st.sampled_from(ids)),
            )
        )
    return wallet, txns


@settings(max_examples=150, deadline=None)
@given(scenarios())
def test_missed_non_negative_and_optimal_at_least_earned(
    case: tuple[list[WalletCard], list[Transaction]],
) -> None:
    wallet, txns = case
    report = score(txns, wallet, ctx())
    for s in report.transactions:
        assert s.missed_cents >= 0
        assert s.optimal_cents >= s.earned_cents
        assert s.missed_cents == s.optimal_cents - s.earned_cents
    assert report.earned_cents == sum((s.earned_cents for s in report.transactions), 0)
    assert report.optimal_cents == sum((s.optimal_cents for s in report.transactions), 0)
    assert report.missed_cents == report.optimal_cents - report.earned_cents


@settings(max_examples=100, deadline=None)
@given(scenarios(), st.randoms(use_true_random=False))
def test_results_independent_of_input_order(
    case: tuple[list[WalletCard], list[Transaction]], rnd: object
) -> None:
    wallet, txns = case
    shuffled = list(txns)
    rnd.shuffle(shuffled)  # type: ignore[attr-defined]
    a, b = score(txns, wallet, ctx()), score(shuffled, wallet, ctx())
    assert a.transactions == b.transactions
    assert (a.earned_cents, a.optimal_cents) == (b.earned_cents, b.optimal_cents)


@settings(max_examples=150, deadline=None)
@given(
    st.sampled_from(range(len(TERMS))),
    st.lists(st.integers(1, 400_000), min_size=1, max_size=6),
    st.sampled_from(CATEGORIES),
)
def test_spend_then_refund_nets_zero(card_index: int, amounts: list[int], category: str) -> None:
    wc = wallet_card(TERMS[card_index], activations=frozenset({(2026, 2)}))
    on = date(2026, 5, 10)
    ledger = CapLedger()
    total_points = Decimal(0)
    for amount in [*amounts, *(-a for a in reversed(amounts))]:
        result = earn(spend(on, str(amount / 100), category), wc, [wc], ctx(), ledger)
        ledger.apply(result.cap_deltas)
        total_points += result.points
    assert total_points == 0
    assert all(v == 0 for v in ledger.snapshot().values())
