"""Best-card simulations (simulate.py): routing, refunds, steady-state cards, caching."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import replace
from datetime import date
from decimal import Decimal

from hypothesis import given, settings
from hypothesis import strategies as st

from app.domain.earn import CapLedger, EarnResult, earn
from app.domain.scoring import order
from app.domain.simulate import (
    MatchCache,
    hypothetical_card,
    prepare_wallet,
    simulate,
    simulate_prepared,
    steady_open_date,
)
from app.domain.types import (
    ChoiceSelection,
    EngineContext,
    RotatingQuarter,
    Transaction,
    WalletCard,
)
from tests.domain.builders import base, cap, card, ctx, rule, spend, wallet_card
from tests.domain.test_properties import scenarios

D = Decimal
ON = date(2026, 3, 10)


def _reference(
    transactions: Sequence[Transaction], wallet: Sequence[WalletCard], c: EngineContext
) -> list[tuple[str, str | None, Decimal]]:
    """The simulation's rules, written plainly: try every open card, no pruning/cache."""
    txns = order(transactions)
    prepared = prepare_wallet(wallet, txns, c)
    by_id = {w.id: w for w in prepared}
    ledger = CapLedger()
    last: dict[tuple[str, str | None], str] = {}
    out: list[tuple[str, str | None, Decimal]] = []

    def best_for(t: Transaction, amount: int) -> EarnResult | None:
        s = replace(t.spend, amount_cents=amount)
        used = by_id.get(t.user_card_id or "")
        cards = [used, *(w for w in prepared if w is not used)] if used else prepared
        best: EarnResult | None = None
        for w in cards:
            if w.is_open_on(s.occurred_on):
                r = earn(s, w, prepared, c, ledger)
                if best is None or r.value_cents > best.value_cents:
                    best = r
        return best

    for t in txns:
        if t.spend.amount_cents >= 0:
            result = best_for(t, t.spend.amount_cents)
            if result is not None:
                last[(t.spend.category, t.spend.merchant)] = result.user_card_id
        else:
            target = None
            if (t.spend.category, t.spend.merchant) in last:
                target = by_id[last[(t.spend.category, t.spend.merchant)]]
            if target is None:
                target = by_id.get(t.user_card_id or "")
            if target is None:
                found = best_for(t, -t.spend.amount_cents)
                target = by_id[found.user_card_id] if found else None
            result = earn(t.spend, target, prepared, c, ledger) if target else None
        if result is not None:
            ledger.apply(result.cap_deltas)
        out.append(
            (t.id, result.user_card_id if result else None, result.value_cents if result else D(0))
        )
    return out


@settings(max_examples=150, deadline=None)
@given(scenarios())
def test_simulation_matches_the_plain_reference(
    case: tuple[list[WalletCard], list[Transaction]],
) -> None:
    wallet, txns = case
    sim = simulate(txns, wallet, ctx())
    got = [(r.transaction_id, r.user_card_id, r.value_cents) for r in sim.routed]
    assert got == _reference(txns, wallet, ctx())
    assert sim.total_cents == sum((r.value_cents for r in sim.routed), D(0))
    assert sum(sim.value_by_card.values(), D(0)) == sim.total_cents
    assert sum(sim.value_by_category.values(), D(0)) == sim.total_cents


@settings(max_examples=60, deadline=None)
@given(scenarios(), st.randoms(use_true_random=False))
def test_simulation_independent_of_input_order(
    case: tuple[list[WalletCard], list[Transaction]], rnd: object
) -> None:
    wallet, txns = case
    shuffled = list(txns)
    rnd.shuffle(shuffled)  # type: ignore[attr-defined]
    assert simulate(txns, wallet, ctx()).routed == simulate(shuffled, wallet, ctx()).routed


@settings(max_examples=60, deadline=None)
@given(scenarios())
def test_shared_cache_gives_the_same_results(
    case: tuple[list[WalletCard], list[Transaction]],
) -> None:
    wallet, txns = case
    ordered = order(txns)
    prepared = prepare_wallet(wallet, ordered, ctx())
    cache = MatchCache()
    first = simulate_prepared(ordered, prepared, ctx(), cache=cache)
    smaller = simulate_prepared(ordered, prepared[1:], ctx(), cache=cache)
    assert first.routed == simulate_prepared(ordered, prepared, ctx()).routed
    assert smaller.routed == simulate_prepared(ordered, prepared[1:], ctx()).routed


def test_each_purchase_goes_to_its_best_card_and_caps_fill_up() -> None:
    grocer = card(
        rule("category", 5, category="groceries", cap_group="g"),
        base(),
        caps=(cap("g", 100, "month"),),
        slug="grocer",
    )
    flat = card(base(2), slug="flat")
    wallet = [wallet_card(grocer, "g"), wallet_card(flat, "f")]
    txns = [
        Transaction("a", spend(ON, 80, "groceries"), "f"),
        # $40: $20 at 5x fills the cap, $20 at 1x = 120 cents on the grocer; the flat 2%
        # card earns 80. The grocer wins.
        Transaction("b", spend(ON, 40, "groceries"), "f"),
        # Cap full: 1x vs 2x, the flat card wins.
        Transaction("c", spend(ON, 40, "groceries"), "g"),
    ]
    sim = simulate(txns, wallet, ctx())
    assert [(r.user_card_id, r.value_cents) for r in sim.routed] == [
        ("g", D(400)),
        ("g", D(120)),
        ("f", D(80)),
    ]
    assert sim.purchases_cents == 16000
    assert sim.purchases_by_card == {"g": 12000, "f": 4000}


def test_ties_go_to_the_card_used_then_wallet_order() -> None:
    a = wallet_card(card(base(2), slug="a"), "a")
    b = wallet_card(card(base(2), slug="b"), "b")
    used_b = Transaction("t1", spend(ON, 10), "b")
    unknown = Transaction("t2", spend(ON, 10), None)
    sim = simulate([used_b, unknown], [a, b], ctx())
    assert [r.user_card_id for r in sim.routed] == ["b", "a"]


def test_refund_routing() -> None:
    a = wallet_card(card(base(2), slug="a"), "a")
    b = wallet_card(card(rule("category", 3, category="dining"), base(), slug="b"), "b")
    txns = [
        Transaction("p1", spend(ON, 100, "dining", merchant="m"), "a"),
        # Reversed where the simulation put the same purchase (b), not on the card used.
        Transaction("r1", spend(ON, -10, "dining", merchant="m"), "a"),
        Transaction("r2", spend(ON, -10, "dining", merchant="m"), "x"),
        # No such purchase simulated: reversed on the card used (a, 2x).
        Transaction("r3", spend(ON, -10, "gas", merchant="x"), "a"),
        # Nothing to go on: reversed on the best card for that purchase (b, 3x).
        Transaction("r4", spend(ON, -10, "dining", merchant="other"), None),
    ]
    sim = simulate(txns, [a, b], ctx())
    assert [(r.user_card_id, r.value_cents) for r in sim.routed] == [
        ("b", D(300)),
        ("b", D(-30)),
        ("b", D(-30)),
        ("a", D(-20)),
        ("b", D(-30)),
    ]
    assert sim.spend_by_card == {"b": 7000, "a": -1000}


def test_no_open_card_earns_nothing() -> None:
    a = wallet_card(card(base(2), slug="a"), "a", opened=date(2027, 1, 1))
    sim = simulate([Transaction("t", spend(ON, 10), None)], [a], ctx())
    assert sim.routed[0].user_card_id is None
    assert sim.total_cents == 0


def test_steady_open_date_skips_intro_rates_and_lines_up_cardmember_years() -> None:
    plain = card(base(), slug="p")
    intro = card(rule("category", 5, category="dining", intro_months=15), base(), slug="i")
    assert steady_open_date(plain, date(2026, 1, 1)) == date(2025, 1, 1)
    assert steady_open_date(intro, date(2026, 1, 1)) == date(2024, 1, 1)
    assert steady_open_date(plain, date(2024, 2, 29)) == date(2023, 2, 28)


def test_hypothetical_card_activates_and_picks_choice() -> None:
    terms = card(
        rule("rotating", 5, requires_activation=True),
        rule("choice", 3, category="dining"),
        rule("choice", 3, category="groceries"),
        base(),
        rotating=(RotatingQuarter(2026, 1, categories=frozenset({"gas"})),),
        slug="h",
    )
    txns = [
        Transaction("a", spend(ON, 50, "dining"), None),
        Transaction("b", spend(ON, 80, "groceries"), None),
    ]
    w = hypothetical_card(terms, "new", date(2026, 1, 1), txns, ctx(), member_id="m")
    assert w.activations == frozenset({(2026, 1)})
    assert w.choice_selections == (ChoiceSelection("groceries"),)
    assert w.member_id == "m"
    assert w.opened_on == date(2025, 1, 1)


def test_auto_choice_card_without_history_gets_the_top_category() -> None:
    auto = card(
        rule("choice", 5),
        base(),
        auto_choice=frozenset({"dining", "gas"}),
        slug="auto",
    )
    w = wallet_card(auto, "auto")
    txns = [
        Transaction("a", spend(ON, 30, "dining"), "other"),
        Transaction("b", spend(ON, 60, "gas"), "other"),
    ]
    prepared = prepare_wallet([w], order(txns), ctx())
    assert [s.category for s in prepared[0].choice_selections] == ["gas"]
    sim = simulate(txns, [w], ctx())
    # dining 1x = 30, gas 5x = 300
    assert sim.total_cents == 330
