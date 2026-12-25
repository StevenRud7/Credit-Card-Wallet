"""Golden scenarios: a wallet + transactions + dates -> expected engine output.

Scenarios are plain dicts (loaded from YAML by the caller: the test suite and
`carddata validate`), so this module stays pure. See tests/golden/README.md for the
format. `check_scenario` returns a list of human-readable failures (empty = pass).
"""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal
from typing import Any

from app.domain.best_card import DEFAULT_QUERY_CENTS, rank_cards
from app.domain.credits import DEFAULT_USAGE_PCT, credit_statuses
from app.domain.ecosystem import ecosystem
from app.domain.fees import fee_check
from app.domain.fit import CategoryChange, PoolingChange, fit, what_if
from app.domain.planner.rules import (
    Account,
    Application,
    ApplicationResult,
    CardKind,
    History,
    IssuerRule,
    Product,
    build_history,
    new_accounts,
)
from app.domain.planner.schedule import Candidate, Plan, PlannerSettings, plan
from app.domain.planner.value import fit_valuer, yearly_spending
from app.domain.scoring import ScoreReport, score
from app.domain.signup_bonus import bonus_progress
from app.domain.types import (
    CapGroup,
    CapPeriod,
    CardTerms,
    ChoiceSelection,
    Credit,
    CreditFrequency,
    EarnMatchType,
    EarnRule,
    EngineContext,
    Exclusion,
    Fee,
    PointsAward,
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

type Data = Mapping[str, Any]


@dataclass(frozen=True, slots=True)
class Scenario:
    name: str
    ctx: EngineContext
    # The member's own cards (all cards when the scenario names no `member`).
    wallet: tuple[WalletCard, ...]
    transactions: tuple[Transaction, ...]
    expect: Data
    # Other household members' cards: they only unlock household pooling.
    household: tuple[WalletCard, ...] = ()
    # Every card product in the scenario, by slug (fit / what-if / downgrade candidates).
    cards: Mapping[str, CardTerms] = field(default_factory=dict)
    # Planner: each card's issuer and kind (`issuer`, `card_kind`, `min_score_range` on a
    # card), and wallet cards whose `counts_toward_524` is false.
    products: Mapping[str, Product] = field(default_factory=dict)
    min_scores: Mapping[str, str] = field(default_factory=dict)
    not_counted: frozenset[str] = frozenset()


def _dec(value: object) -> Decimal:
    return Decimal(str(value))


def _date(value: object) -> date:
    if isinstance(value, date):
        return value
    return date.fromisoformat(str(value))


def _opt_date(value: object) -> date | None:
    return None if value is None else _date(value)


def _opt_str(value: object) -> str | None:
    return None if value is None else str(value)


def _opt_dec(value: object) -> Decimal | None:
    return None if value is None else _dec(value)


def _opt_int(value: object) -> int | None:
    return None if value is None else int(str(value))


def _rule(d: Data) -> EarnRule:
    return EarnRule(
        match_type=EarnMatchType(d["type"]),
        multiplier=_dec(d["multiplier"]),
        category=d.get("category"),
        merchant=d.get("merchant"),
        cap_group=d.get("cap_group"),
        requires_activation=bool(d.get("requires_activation", False)),
        portal_only=bool(d.get("portal_only", False)),
        apple_pay_only=bool(d.get("apple_pay_only", False)),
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
            PoolingRule(
                pools_into=p["pools_into"],
                requires_any=frozenset(p["requires_any"]),
                household=bool(p.get("household", False)),
            )
            for p in d.get("pooling", [])
        ),
        auto_choice=frozenset(d.get("auto_choice", [])),
        fees=tuple(
            Fee(
                annual_fee_cents=int(f["annual_fee_cents"]),
                first_year_fee_cents=_opt_int(f.get("first_year_fee_cents")),
                valid_from=_date(f.get("valid_from", date.min)),
                valid_to=_opt_date(f.get("valid_to")),
            )
            for f in d.get("fees", [])
        ),
        credits=tuple(_credit(c) for c in d.get("credits", [])),
        signup_bonuses=tuple(
            SignupBonus(
                min_spend_cents=int(b["min_spend_cents"]),
                window_days=int(b["window_days"]),
                points=_opt_int(b.get("points")),
                cents=_opt_int(b.get("cents")),
                program=b.get("program"),
                match_multiplier=_opt_dec(b.get("match_multiplier")),
                match_days=_opt_int(b.get("match_days")),
                valid_from=_date(b.get("valid_from", date.min)),
                valid_to=_opt_date(b.get("valid_to")),
            )
            for b in d.get("signup_bonuses", [])
        ),
        awards=tuple(
            PointsAward(
                key=a["key"],
                name=a.get("name", a["key"]),
                program=a["program"],
                points=int(a["points"]),
                frequency=CreditFrequency(a.get("frequency", "annual")),
                reset_basis=ResetBasis(a.get("reset_basis", "cardmember_year")),
                every_n_years=_opt_int(a.get("every_n_years")),
                unlock_spend_cents=_opt_int(a.get("unlock_spend_cents")),
                valid_from=_date(a.get("valid_from", date.min)),
                valid_to=_opt_date(a.get("valid_to")),
            )
            for a in d.get("awards", [])
        ),
    )


def _credit(c: Data) -> Credit:
    return Credit(
        key=c["key"],
        name=c.get("name", c["key"]),
        amount_cents=int(c["amount_cents"]),
        frequency=CreditFrequency(c["frequency"]),
        reset_basis=ResetBasis(c.get("reset_basis", "calendar")),
        every_n_years=_opt_int(c.get("every_n_years")),
        unlock_spend_cents=_opt_int(c.get("unlock_spend_cents")),
        valid_from=_date(c.get("valid_from", date.min)),
        valid_to=_opt_date(c.get("valid_to")),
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
        apple_pay=d.get("apple_pay") if isinstance(d.get("apple_pay"), bool) else None,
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
        no_apple_pay=frozenset(data.get("no_apple_pay", [])),
    )
    cards = {slug: _card(slug, c) for slug, c in data["cards"].items()}
    every_card = tuple(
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
            pays_with_apple_pay=bool(w.get("pays_with_apple_pay", True)),
            member_id=_opt_str(w.get("member")),
        )
        for w in data["wallet"]
    )
    # A scenario that names a `member` scores that member's cards; the other members'
    # cards only unlock household pooling.
    if "member" in data:
        member = _opt_str(data["member"])
        wallet = tuple(w for w in every_card if w.member_id == member)
        household = tuple(w for w in every_card if w.member_id != member)
    else:
        wallet, household = every_card, ()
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
        household=household,
        cards=cards,
        products={
            slug: Product(
                slug,
                str(c.get("name", slug)),
                _opt_str(c.get("issuer")),
                CardKind(c.get("card_kind", "personal")),
            )
            for slug, c in data["cards"].items()
        },
        min_scores={
            slug: str(c["min_score_range"])
            for slug, c in data["cards"].items()
            if c.get("min_score_range")
        },
        not_counted=frozenset(
            str(w["id"]) for w in data["wallet"] if w.get("counts_toward_524") is False
        ),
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
    so_far = score(history, scenario.wallet, scenario.ctx, household=scenario.household)
    ranking = rank_cards(
        spend,
        list(so_far.wallet),
        scenario.ctx,
        so_far.ledger,
        household=scenario.household,
        # Confirmed merchant codings: wallet card id -> category.
        category_overrides={str(k): str(v) for k, v in query.get("coded_as", {}).items()},
    )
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
    report = score(
        scenario.transactions, scenario.wallet, scenario.ctx, household=scenario.household
    )
    _check_transactions(scenario, report, failures)
    _check_totals(scenario, report, failures)
    for i, query in enumerate(scenario.expect.get("best_card", [])):
        _check_best_card(scenario, i, query, failures)
    for name, check in _PLANNING_CHECKS.items():
        for i, query in enumerate(scenario.expect.get(name, [])):
            check(scenario, f"{scenario.name}/{name}[{i}]", query, failures)
    return failures


# ---------------------------------------------------------------- Phase 2 expectations
# Each block mixes inputs (card, as_of, ...) and expected values. Expected values name a
# result field, with or without its `_cents` suffix (e.g. `net` -> `net_cents`); money
# is compared exactly as a Decimal, dates as ISO dates, anything else by equality.


def _matches(expected: object, actual: object) -> bool:
    if isinstance(actual, bool) or actual is None or isinstance(actual, str):
        return expected == actual or str(expected) == str(actual)
    if isinstance(actual, (int, Decimal)):
        return _dec(expected) == Decimal(actual)
    if isinstance(actual, date):
        return expected is not None and _date(expected) == actual
    if isinstance(actual, tuple):
        return list(_as_list(expected)) == [str(a) for a in actual]
    return expected == actual


def _attr(obj: object, name: str) -> tuple[bool, object]:
    for attr in (name, f"{name}_cents"):
        if hasattr(obj, attr):
            return True, getattr(obj, attr)
    return False, None


def _fields(
    failures: list[str], where: str, expected: Data, obj: object, skip: frozenset[str]
) -> None:
    for name, value in expected.items():
        if name in skip:
            continue
        found, actual = _attr(obj, name)
        if not found:
            failures.append(f"{where}.{name}: no such result field")
        elif not _matches(value, actual):
            shown = actual.normalize() if isinstance(actual, Decimal) else actual
            failures.append(f"{where}.{name}: expected {value}, got {shown}")


def _check_reasons(
    failures: list[str], where: str, reasons: Sequence[str], needles: object
) -> None:
    for needle in _reasons_lack(reasons, needles):
        failures.append(f"{where}: reasons {list(reasons)} lack {needle!r}")


def _credit_usage(q: Data) -> dict[tuple[str, date], int]:
    return {
        (str(u["credit"]), _date(u["period_start"])): int(u["cents"])
        for u in q.get("credits_used", [])
    }


def _profile(q: Data) -> dict[str, int] | None:
    profile = q.get("profile")
    return None if profile is None else {str(k): int(v) for k, v in profile.items()}


_INPUTS = frozenset(
    {
        "card",
        "as_of",
        "credits_used",
        "awards_used",
        "downgrade_to",
        "usage_pct",
        "profile",
        "candidate",
        "add",
        "remove",
        "reasons_include",
    }
)


def _check_fee_check(scenario: Scenario, where: str, q: Data, failures: list[str]) -> None:
    result = fee_check(
        str(q["card"]),
        scenario.wallet,
        scenario.transactions,
        scenario.ctx,
        _date(q["as_of"]),
        credits_used=_credit_usage(q),
        awards_used=q.get("awards_used"),
        downgrade_to=[scenario.cards[slug] for slug in q.get("downgrade_to", [])],
        household=scenario.household,
        usage_pct=_dec(q.get("usage_pct", DEFAULT_USAGE_PCT)),
    )
    windows = frozenset({"trailing_12_months", "cardmember_year", "downgrades"})
    _fields(failures, where, q, result, _INPUTS | windows | {"downgrade_ranking"})
    for name in ("trailing_12_months", "cardmember_year"):
        if name in q:
            _fields(failures, f"{where}.{name}", q[name], getattr(result, name), frozenset())
    if "downgrade_ranking" in q:
        got = [o.slug for o in result.downgrades]
        if got != list(q["downgrade_ranking"]):
            failures.append(
                f"{where}.downgrade_ranking: expected {q['downgrade_ranking']}, got {got}"
            )
    options = {o.slug: o for o in result.downgrades}
    for slug, exp in q.get("downgrades", {}).items():
        if slug not in options:
            failures.append(f"{where}.downgrades: {slug} missing")
            continue
        _fields(failures, f"{where}.downgrades.{slug}", exp, options[slug], _INPUTS)
        _check_reasons(
            failures,
            f"{where}.downgrades.{slug}",
            options[slug].reasons,
            exp.get("reasons_include"),
        )
    _check_reasons(failures, where, result.reasons, q.get("reasons_include"))


def _check_credits(scenario: Scenario, where: str, q: Data, failures: list[str]) -> None:
    card = next(w for w in scenario.wallet if w.id == str(q["card"]))
    statuses = {
        s.key: s
        for s in credit_statuses(card, _date(q["as_of"]), _credit_usage(q), scenario.transactions)
    }
    for key, exp in q.get("credits", {}).items():
        if key not in statuses:
            failures.append(f"{where}.{key}: credit missing")
            continue
        _fields(failures, f"{where}.{key}", exp, statuses[key], _INPUTS)
        _check_reasons(
            failures, f"{where}.{key}", statuses[key].reasons, exp.get("reasons_include")
        )
    if "keys" in q and sorted(statuses) != sorted(q["keys"]):
        failures.append(f"{where}.keys: expected {sorted(q['keys'])}, got {sorted(statuses)}")


def _check_signup_bonus(scenario: Scenario, where: str, q: Data, failures: list[str]) -> None:
    card = next(w for w in scenario.wallet if w.id == str(q["card"]))
    result = bonus_progress(
        card, scenario.transactions, scenario.ctx, _date(q["as_of"]), wallet=scenario.wallet
    )
    _fields(failures, where, q, result, _INPUTS)
    _check_reasons(failures, where, result.reasons, q.get("reasons_include"))


def _check_changes(
    failures: list[str], where: str, expected: Data, changes: Sequence[CategoryChange]
) -> None:
    got = {c.category: c.gain_cents for c in changes}
    if sorted(got) != sorted(expected):
        failures.append(f"{where}: expected categories {sorted(expected)}, got {sorted(got)}")
    for category, gain in expected.items():
        if category in got and _dec(gain) != got[category]:
            failures.append(f"{where}.{category}: expected {gain}, got {got[category].normalize()}")


def _check_pooling(
    failures: list[str], where: str, expected: Data, changes: Sequence[PoolingChange]
) -> None:
    got = {c.user_card_id: c for c in changes}
    if sorted(got) != sorted(expected):
        failures.append(f"{where}: expected cards {sorted(expected)}, got {sorted(got)}")
    for card_id, exp in expected.items():
        if card_id in got:
            _fields(failures, f"{where}.{card_id}", exp, got[card_id], frozenset())


def _check_list(failures: list[str], where: str, expected: object, actual: Sequence[str]) -> None:
    if list(_as_list(expected)) != list(actual):
        failures.append(f"{where}: expected {expected}, got {list(actual)}")


def _check_what_if(scenario: Scenario, where: str, q: Data, failures: list[str]) -> None:
    profile = _profile(q)
    result = what_if(
        scenario.wallet,
        scenario.ctx,
        _date(q["as_of"]),
        transactions=None if profile is not None else scenario.transactions,
        profile=profile,
        added=[scenario.cards[slug] for slug in q.get("add", [])],
        removed=[str(r) for r in q.get("remove", [])],
        household=scenario.household,
        usage_pct=_dec(q.get("usage_pct", DEFAULT_USAGE_PCT)),
    )
    special = frozenset(
        {
            "before",
            "after",
            "new_categories",
            "lost_categories",
            "new_programs",
            "lost_programs",
            "pooling_changes",
        }
    )
    _fields(failures, where, q, result, _INPUTS | special)
    for name in ("before", "after"):
        if name in q:
            _fields(failures, f"{where}.{name}", q[name], getattr(result, name), frozenset())
    for name in ("new_categories", "lost_categories"):
        if name in q:
            _check_changes(failures, f"{where}.{name}", q[name], getattr(result, name))
    for name in ("new_programs", "lost_programs"):
        if name in q:
            _check_list(failures, f"{where}.{name}", q[name], getattr(result, name))
    if "pooling_changes" in q:
        _check_pooling(
            failures, f"{where}.pooling_changes", q["pooling_changes"], result.pooling_changes
        )
    _check_reasons(failures, where, result.reasons, q.get("reasons_include"))


def _check_fit(scenario: Scenario, where: str, q: Data, failures: list[str]) -> None:
    profile = _profile(q)
    result = fit(
        scenario.cards[str(q["candidate"])],
        scenario.wallet,
        scenario.ctx,
        _date(q["as_of"]),
        transactions=None if profile is not None else scenario.transactions,
        profile=profile,
        household=scenario.household,
        usage_pct=_dec(q.get("usage_pct", DEFAULT_USAGE_PCT)),
    )
    special = frozenset({"new_categories", "new_programs", "pooling_unlocks"})
    _fields(failures, where, q, result, _INPUTS | special)
    if "new_categories" in q:
        _check_changes(
            failures, f"{where}.new_categories", q["new_categories"], result.new_categories
        )
    if "new_programs" in q:
        _check_list(failures, f"{where}.new_programs", q["new_programs"], result.new_programs)
    if "pooling_unlocks" in q:
        _check_pooling(
            failures, f"{where}.pooling_unlocks", q["pooling_unlocks"], result.pooling_unlocks
        )
    _check_reasons(failures, where, result.reasons, q.get("reasons_include"))


def _check_ecosystem(scenario: Scenario, where: str, q: Data, failures: list[str]) -> None:
    profile = _profile(q)
    result = ecosystem(
        scenario.wallet,
        scenario.ctx,
        _date(q["as_of"]),
        transactions=None if profile is not None else scenario.transactions,
        profile=profile,
        household=scenario.household,
    )
    special = frozenset({"programs", "links", "opportunities"})
    _fields(failures, where, q, result, _INPUTS | special)
    if "programs" in q:
        got = {p.program: list(p.user_card_ids) for p in result.programs}
        exp = {k: list(_as_list(v)) for k, v in q["programs"].items()}
        if got != exp:
            failures.append(f"{where}.programs: expected {exp}, got {got}")
    if "links" in q:
        got_links = {link.user_card_id: link for link in result.links}
        if sorted(got_links) != sorted(q["links"]):
            failures.append(
                f"{where}.links: expected {sorted(q['links'])}, got {sorted(got_links)}"
            )
        for card_id, exp_link in q["links"].items():
            if card_id in got_links:
                _fields(
                    failures, f"{where}.links.{card_id}", exp_link, got_links[card_id], frozenset()
                )
    if "opportunities" in q:
        got_opps = {(o.user_card_id, o.into_program): o for o in result.opportunities}
        for card_id, exp_opp in q["opportunities"].items():
            key = (card_id, str(exp_opp["into_program"]))
            if key not in got_opps:
                failures.append(f"{where}.opportunities: {key} missing")
                continue
            _fields(
                failures, f"{where}.opportunities.{card_id}", exp_opp, got_opps[key], frozenset()
            )
    _check_reasons(failures, where, result.reasons, q.get("reasons_include"))


# ---------------------------------------------------------------- planner
# A `planner` block runs the next-card planner for one member (`member`, or the cards
# without a member). Inputs: as_of, horizon (months, default 12), profile (spending;
# default: the scenario's transactions), candidates (card slugs), settings, rules (issuer
# rules as in issuer-rules.yaml, plus `enforced`), applications. Values are measured
# against every wallet card in the scenario (the household), as the API does. Wallet
# `closed_on` is exclusive (engine dates); the planner's last open day is the day before.


def _planner_rule(d: Data) -> IssuerRule:
    return IssuerRule(
        slug=str(d["slug"]),
        issuer=str(d["issuer"]),
        name=str(d.get("name", d["slug"])),
        rule_type=str(d["rule_type"]),
        params=dict(d.get("params", {})),
        scope=dict(d.get("scope", {})),
        explanation=str(d.get("explanation", "")),
        enforced=bool(d.get("enforced", True)),
    )


def _application(scenario: Scenario, d: Data) -> Application:
    slug = _opt_str(d.get("card"))
    product = (
        scenario.products[slug]
        if slug is not None
        else Product(
            None,
            str(d.get("name", "Other card")),
            _opt_str(d.get("issuer")),
            CardKind(d.get("card_kind", "personal")),
        )
    )
    return Application(
        applied_on=_date(d["applied_on"]),
        result=ApplicationResult(d.get("result", "approved")),
        product=product,
        bonus_received_on=_opt_date(d.get("bonus_received_on")),
    )


def _planner_settings(s: Data) -> PlannerSettings:
    return PlannerSettings(
        score_range=_opt_str(s.get("score_range")),
        loan_date=_opt_date(s.get("loan_date")),
        loan_type=_opt_str(s.get("loan_type")),
        pause_months=int(s.get("pause_months", 6)),
        max_new_per_year=int(s.get("max_new_per_year", 4)),
        spacing_days=int(s.get("spacing_days", 90)),
    )


@dataclass(frozen=True, slots=True)
class PlannerRun:
    plan: Plan
    history: History


def run_planner(scenario: Scenario, q: Data) -> PlannerRun:
    """Run a `planner` block's inputs (see above)."""
    as_of = _date(q["as_of"])
    member = _opt_str(q.get("member"))
    every = (*scenario.wallet, *scenario.household)
    accounts = [
        Account(
            scenario.products[w.card.slug],
            w.opened_on,
            None if w.closed_on is None else w.closed_on - timedelta(days=1),
            counts_toward_new_accounts=w.id not in scenario.not_counted,
        )
        for w in every
        if w.member_id == member
    ]
    applications = [_application(scenario, a) for a in q.get("applications", [])]
    history = build_history(accounts, applications)
    profile = _profile(q)
    txns = None if profile is not None else scenario.transactions
    spending = yearly_spending(txns, profile, as_of)
    slugs = [str(s) for s in q["candidates"]]
    valuer = fit_valuer(
        {slug: scenario.cards[slug] for slug in slugs},
        every,
        scenario.ctx,
        as_of,
        member_id=member,
        transactions=txns,
        profile=profile,
        scale=spending.scale,
    )
    result = plan(
        candidates=[
            Candidate(scenario.products[slug], scenario.min_scores.get(slug)) for slug in slugs
        ],
        valuer=valuer,
        history=history,
        rules=[_planner_rule(r) for r in q.get("rules", [])],
        settings=_planner_settings(q.get("settings", {})),
        as_of=as_of,
        months=int(q.get("horizon", 12)),
        yearly_spend_cents=spending.yearly_cents,
    )
    return PlannerRun(result, history)


def _check_planner_picks(failures: list[str], where: str, q: Data, result: Plan) -> None:
    got = [p.slug for p in result.picks]
    want = [str(p["card"]) for p in q["picks"]]
    if got != want:
        failures.append(f"{where}.picks: expected {want}, got {got}")
    for exp, pick in zip(q["picks"], result.picks, strict=False):
        pw = f"{where}.picks.{pick.slug}"
        _fields(failures, pw, exp, pick, _INPUTS | {"card"})
        _check_reasons(failures, pw, pick.why, exp.get("reasons_include"))


def _check_planner_months(failures: list[str], where: str, q: Data, result: Plan) -> None:
    by_month = {f"{m.month:%Y-%m}": m for m in result.months}
    for month, status in q.get("month_status", {}).items():
        got = by_month.get(str(month))
        if got is None:
            failures.append(f"{where}.month_status.{month}: not in the plan")
        elif got.status != status:
            failures.append(f"{where}.month_status.{month}: expected {status}, got {got.status}")
    for slug, months in q.get("candidate_months", {}).items():
        for month, status in months.items():
            got = by_month.get(str(month))
            row = next((c for c in got.candidates if c.slug == slug), None) if got else None
            if row is None:
                failures.append(f"{where}.candidate_months.{slug}.{month}: missing")
            elif row.status != status:
                failures.append(
                    f"{where}.candidate_months.{slug}.{month}: expected {status}, got {row.status}"
                )


def _check_planner(scenario: Scenario, where: str, q: Data, failures: list[str]) -> None:
    run = run_planner(scenario, q)
    result = run.plan
    if "new_cards_24" in q:
        got = len(new_accounts(run.history, result.as_of, 24, frozenset({CardKind.PERSONAL})))
        if got != int(q["new_cards_24"]):
            failures.append(f"{where}.new_cards_24: expected {q['new_cards_24']}, got {got}")
    if "yearly_spend" in q:
        _cmp(
            failures,
            f"{where}.yearly_spend",
            q["yearly_spend"],
            Decimal(result.yearly_spend_cents),
        )
    if "picks" in q:
        _check_planner_picks(failures, where, q, result)
    _check_planner_months(failures, where, q, result)
    summaries = {c.slug: c for c in result.candidates}
    for slug, exp in q.get("candidate_results", {}).items():
        cw = f"{where}.candidates.{slug}"
        summary = summaries.get(str(slug))
        if summary is None:
            failures.append(f"{cw}: missing")
            continue
        _fields(failures, cw, exp, summary, frozenset({"why_not_include", "cautions_include"}))
        _check_reasons(failures, cw, summary.why_not_now, exp.get("why_not_include"))
        _check_reasons(failures, cw, summary.cautions, exp.get("cautions_include"))


type _Check = Callable[[Scenario, str, Data, list[str]], None]

_PLANNING_CHECKS: dict[str, _Check] = {
    "fee_check": _check_fee_check,
    "credits": _check_credits,
    "signup_bonus": _check_signup_bonus,
    "what_if": _check_what_if,
    "fit": _check_fit,
    "ecosystem": _check_ecosystem,
    "planner": _check_planner,
}


def _as_list(value: object) -> Sequence[str]:
    if value is None:
        return []
    if isinstance(value, str):
        return [value]
    if isinstance(value, (list, tuple)):
        return [str(v) for v in value]
    return [str(value)]
