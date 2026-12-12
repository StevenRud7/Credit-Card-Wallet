"""Golden scenarios: a wallet + transactions + dates -> expected engine output.

Scenarios are plain dicts (loaded from YAML by the caller: the test suite and
`carddata validate`), so this module stays pure. See tests/golden/README.md for the
format. `check_scenario` returns a list of human-readable failures (empty = pass).
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Any

from app.domain.best_card import DEFAULT_QUERY_CENTS, rank_cards
from app.domain.scoring import ScoreReport, score
from app.domain.types import (
    CapGroup,
    CapPeriod,
    CardTerms,
    ChoiceSelection,
    EarnMatchType,
    EarnRule,
    EngineContext,
    Exclusion,
    PoolingRule,
    Program,
    ProgramKind,
    RotatingQuarter,
    Spend,
    Transaction,
    WalletCard,
)

type Data = Mapping[str, Any]


@dataclass(frozen=True, slots=True)
class Scenario:
    name: str
    ctx: EngineContext
    wallet: tuple[WalletCard, ...]
    transactions: tuple[Transaction, ...]
    expect: Data


def _dec(value: object) -> Decimal:
    return Decimal(str(value))


def _date(value: object) -> date:
    if isinstance(value, date):
        return value
    return date.fromisoformat(str(value))


def _opt_date(value: object) -> date | None:
    return None if value is None else _date(value)


def _rule(d: Data) -> EarnRule:
    return EarnRule(
        match_type=EarnMatchType(d["type"]),
        multiplier=_dec(d["multiplier"]),
        category=d.get("category"),
        merchant=d.get("merchant"),
        cap_group=d.get("cap_group"),
        requires_activation=bool(d.get("requires_activation", False)),
        portal_only=bool(d.get("portal_only", False)),
        valid_from=_date(d.get("valid_from", date.min)),
        valid_to=_opt_date(d.get("valid_to")),
        min_transaction_cents=d.get("min_transaction_cents"),
        intro_months=d.get("intro_months"),
        ratio_tiers=tuple(
            (_dec(t["min_pct"]), _dec(t["multiplier"])) for t in d.get("ratio_tiers", [])
        ),
    )


def _card(slug: str, d: Data) -> CardTerms:
    return CardTerms(
        slug=slug,
        name=d.get("name", slug),
        program=d["program"],
        earn_rules=tuple(_rule(r) for r in d.get("earn", [])),
        cap_groups=tuple(
            CapGroup(
                key=c["key"],
                amount_cents=int(c["amount_cents"]),
                period=CapPeriod(c["period"]),
                rate_after_cap=_dec(c.get("rate_after_cap", 1)),
                valid_from=_date(c.get("valid_from", date.min)),
                valid_to=_opt_date(c.get("valid_to")),
            )
            for c in d.get("cap_groups", [])
        ),
        exclusions=tuple(
            Exclusion(category=e.get("category"), merchant=e.get("merchant"), note=e.get("note"))
            for e in d.get("exclusions", [])
        ),
        rotating=tuple(
            RotatingQuarter(
                year=int(q["year"]),
                quarter=int(q["quarter"]),
                categories=frozenset(q.get("categories", [])),
                merchants=frozenset(q.get("merchants", [])),
                cap_group=q.get("cap_group"),
            )
            for q in d.get("rotating", [])
        ),
        pooling=tuple(
            PoolingRule(pools_into=p["pools_into"], requires_any=frozenset(p["requires_any"]))
            for p in d.get("pooling", [])
        ),
        auto_choice=frozenset(d.get("auto_choice", [])),
    )


def _activation(text: str) -> tuple[int, int]:
    year, quarter = str(text).split("-Q")
    return int(year), int(quarter)


def _spend(d: Data) -> Spend:
    return Spend(
        occurred_on=_date(d["date"]),
        amount_cents=int(d.get("amount_cents", DEFAULT_QUERY_CENTS)),
        category=d["category"],
        merchant=d.get("merchant"),
        merchant_category=d.get("merchant_category"),
        via_portal=bool(d.get("portal", False)),
    )


def load_scenario(data: Data) -> Scenario:
    programs = {
        slug: Program(
            slug=slug,
            name=p.get("name", slug),
            kind=ProgramKind(p.get("kind", "points")),
            default_cpp=_dec(p["cpp"]),
        )
        for slug, p in data["programs"].items()
    }
    ctx = EngineContext(
        programs=programs,
        category_parents=dict(data.get("categories", {})),
        cpp_overrides={k: _dec(v) for k, v in data.get("cpp_overrides", {}).items()},
    )
    cards = {slug: _card(slug, c) for slug, c in data["cards"].items()}
    wallet = tuple(
        WalletCard(
            id=str(w["id"]),
            card=cards[w["card"]],
            opened_on=_date(w["opened_on"]),
            closed_on=_opt_date(w.get("closed_on")),
            activations=frozenset(_activation(a) for a in w.get("activations", [])),
            choice_selections=tuple(
                ChoiceSelection(
                    category=c["category"],
                    valid_from=_date(c.get("valid_from", date.min)),
                    valid_to=_opt_date(c.get("valid_to")),
                )
                for c in w.get("choices", [])
            ),
            nickname=w.get("nickname"),
        )
        for w in data["wallet"]
    )
    transactions = tuple(
        Transaction(id=str(t["id"]), spend=_spend(t), user_card_id=t.get("card"))
        for t in data.get("transactions", [])
    )
    return Scenario(
        name=str(data["name"]),
        ctx=ctx,
        wallet=wallet,
        transactions=transactions,
        expect=data.get("expect", {}),
    )


def _cmp(failures: list[str], where: str, expected: object, actual: Decimal) -> None:
    if _dec(expected) != actual:
        failures.append(f"{where}: expected {expected}, got {actual.normalize()}")


_VALUE_FIELDS = ("earned", "optimal", "missed")


def _check_transactions(scenario: Scenario, report: ScoreReport, failures: list[str]) -> None:
    by_id = {s.transaction_id: s for s in report.transactions}
    for txn_id, exp in scenario.expect.get("transactions", {}).items():
        where = f"{scenario.name}/{txn_id}"
        got = by_id.get(str(txn_id))
        if got is None:
            failures.append(f"{where}: transaction missing")
            continue
        for name in _VALUE_FIELDS:
            if name in exp:
                _cmp(failures, f"{where}.{name}", exp[name], getattr(got, f"{name}_cents"))
        if "best_card" in exp and got.best_user_card_id != exp["best_card"]:
            failures.append(
                f"{where}.best_card: expected {exp['best_card']}, got {got.best_user_card_id}"
            )


def _check_totals(scenario: Scenario, report: ScoreReport, failures: list[str]) -> None:
    totals = scenario.expect.get("totals", {})
    for name in _VALUE_FIELDS:
        if name in totals:
            where = f"{scenario.name}/totals.{name}"
            _cmp(failures, where, totals[name], getattr(report, f"{name}_cents"))


def _reasons_lack(reasons: Sequence[str], needles: object) -> list[str]:
    return [n for n in _as_list(needles) if not any(n in reason for reason in reasons)]


def _check_best_card(scenario: Scenario, i: int, query: Data, failures: list[str]) -> None:
    spend = _spend(query["query"])
    history = [t for t in scenario.transactions if t.spend.occurred_on <= spend.occurred_on]
    so_far = score(history, scenario.wallet, scenario.ctx)
    ranking = rank_cards(spend, list(so_far.wallet), scenario.ctx, so_far.ledger)
    where = f"{scenario.name}/best_card[{i}]"
    order = [r.user_card_id for r in ranking]
    if "ranking" in query and order != list(query["ranking"]):
        failures.append(f"{where}.ranking: expected {query['ranking']}, got {order}")
    if not ranking:
        failures.append(f"{where}: no open cards")
        return
    top = ranking[0]
    if "top_value" in query:
        _cmp(failures, f"{where}.top_value", query["top_value"], top.value_cents)
    for needle in _reasons_lack(top.reasons, query.get("reasons_include")):
        failures.append(f"{where}: top reasons {list(top.reasons)} lack {needle!r}")
    by_card = {r.user_card_id: r for r in ranking}
    for card_id, needles in query.get("card_reasons_include", {}).items():
        match = by_card.get(card_id)
        if match is None:
            failures.append(f"{where}: card {card_id} not ranked")
            continue
        for needle in _reasons_lack(match.reasons, needles):
            failures.append(f"{where}: {card_id} reasons {list(match.reasons)} lack {needle!r}")


def check_scenario(scenario: Scenario) -> list[str]:
    """Compare engine output with the scenario's expectations; [] means it passes."""
    failures: list[str] = []
    report = score(scenario.transactions, scenario.wallet, scenario.ctx)
    _check_transactions(scenario, report, failures)
    _check_totals(scenario, report, failures)
    for i, query in enumerate(scenario.expect.get("best_card", [])):
        _check_best_card(scenario, i, query, failures)
    return failures


def _as_list(value: object) -> Sequence[str]:
    if value is None:
        return []
    if isinstance(value, str):
        return [value]
    if isinstance(value, (list, tuple)):
        return [str(v) for v in value]
    return [str(value)]
