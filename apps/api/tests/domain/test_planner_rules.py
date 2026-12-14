"""Issuer-rule evaluators (domain/planner/rules.py): one per rule type, data-driven."""

from __future__ import annotations

from collections.abc import Mapping
from datetime import date

from app.domain.planner.rules import (
    EVALUATORS,
    Account,
    Application,
    ApplicationResult,
    CardKind,
    History,
    IssuerRule,
    Product,
    RuleEffect,
    RuleType,
    Status,
    applies_to,
    build_history,
    earliest_allowed,
    evaluate,
    new_accounts,
    window_end,
)

ON = date(2026, 12, 14)
GOLD = Product("x-gold", "X Gold", "bank-x")
CASH = Product("x-cash", "X Cash", "bank-x")
OTHER = Product("y-card", "Y Card", "bank-y")
BIZ = Product("x-biz", "X Business", "bank-x", CardKind.BUSINESS)

ALL_PERSONAL: Mapping[str, object] = {"all_issuer_cards": True, "card_kind": "personal"}


def rule(
    rule_type: RuleType, scope: Mapping[str, object] | None = None, **params: object
) -> IssuerRule:
    return IssuerRule(
        slug=f"x-{rule_type.value}",
        issuer="bank-x",
        name=f"X {rule_type.value}",
        rule_type=rule_type.value,
        params={"effect": "no_approval", **params},
        scope=dict(scope or ALL_PERSONAL),
        explanation="Explained.",
    )


def acct(
    product: Product,
    opened: date,
    closed: date | None = None,
    *,
    counts_toward_new_accounts: bool = True,
    bonus_received_on: date | None = None,
) -> Account:
    return Account(
        product,
        opened,
        closed,
        counts_toward_new_accounts=counts_toward_new_accounts,
        bonus_received_on=bonus_received_on,
    )


def history(*accounts: Account) -> History:
    return History(accounts=accounts)


COUNT_ALL = {"issuers": "all", "card_kinds": ["personal"], "include_authorized_users": True}
COUNT_SAME = {"issuers": "same", "card_kinds": ["personal"], "include_authorized_users": False}


def test_every_rule_type_but_custom_has_an_evaluator() -> None:
    assert set(EVALUATORS) == {t.value for t in RuleType} - {RuleType.CUSTOM.value}


def test_scope_all_issuer_cards_by_kind_and_card_lists() -> None:
    r = rule(RuleType.CUSTOM)
    assert applies_to(r, GOLD)
    assert not applies_to(r, BIZ)
    assert not applies_to(r, OTHER)
    listed = rule(RuleType.CUSTOM, {"cards": ["x-gold"]})
    assert applies_to(listed, GOLD)
    assert not applies_to(listed, CASH)
    any_kind = rule(RuleType.CUSTOM, {"all_issuer_cards": True})
    assert applies_to(any_kind, BIZ)


def test_window_count_blocks_and_clears_when_the_oldest_ages_out() -> None:
    r = rule(
        RuleType.MAX_NEW_ACCOUNTS_IN_WINDOW,
        max_accounts=2,
        window={"months": 24},
        counts=COUNT_ALL,
    )
    h = history(
        acct(OTHER, date(2025, 1, 10)),
        acct(OTHER, date(2025, 6, 1)),
        acct(OTHER, date(2026, 3, 1)),
        # Not counted: business card, and an authorized-user card marked as not counting.
        acct(BIZ, date(2026, 4, 1)),
        acct(OTHER, date(2026, 5, 1), counts_toward_new_accounts=False),
    )
    result = evaluate(GOLD, h, [r], ON)
    assert result.status is Status.BLOCKED
    # 3 counted > 2: the first to end (2025-01-10 + 24 months) clears it.
    assert result.clears_on == date(2027, 1, 10)
    assert (
        "3 new personal cards in the last 24 months (2 or fewer needed)" in result.blocks[0].detail
    )
    assert evaluate(GOLD, h, [r], date(2027, 1, 10)).status is Status.ALLOWED


def test_velocity_counts_only_the_same_issuer_in_days() -> None:
    r = rule(RuleType.APPLICATION_VELOCITY, max_accounts=0, window={"days": 8}, counts=COUNT_SAME)
    h = history(acct(OTHER, date(2026, 12, 10)), acct(CASH, date(2026, 12, 10)))
    result = evaluate(GOLD, h, [r], ON)
    assert result.clears_on == date(2026, 12, 18)
    assert "1 new bank-x personal card in the last 8 days" in result.blocks[0].detail
    assert evaluate(GOLD, history(acct(OTHER, ON)), [r], ON).status is Status.ALLOWED


def test_counts_card_list_limits_what_counts() -> None:
    counts = {**COUNT_SAME, "cards": ["x-cash"]}
    r = rule(RuleType.APPLICATION_VELOCITY, max_accounts=0, window={"days": 90}, counts=counts)
    assert evaluate(GOLD, history(acct(GOLD, date(2026, 12, 1))), [r], ON).status is Status.ALLOWED
    assert evaluate(GOLD, history(acct(CASH, date(2026, 12, 1))), [r], ON).status is Status.BLOCKED


def test_max_open_cards_has_no_end_date() -> None:
    r = rule(RuleType.MAX_OPEN_CARDS, max_open=2, counts=COUNT_SAME)
    h = history(acct(CASH, date(2020, 1, 1)), acct(GOLD, date(2021, 1, 1)))
    result = evaluate(GOLD, h, [r], ON)
    assert result.status is Status.BLOCKED
    assert result.clears_on is None
    closed = history(acct(CASH, date(2020, 1, 1)), acct(GOLD, date(2021, 1, 1), date(2025, 1, 1)))
    assert evaluate(GOLD, closed, [r], ON).status is Status.ALLOWED


def test_once_per_lifetime_held_this_card_or_a_family() -> None:
    r = rule(RuleType.BONUS_ONCE_PER_LIFETIME, effect="no_bonus", trigger="held", on="this_card")
    h = history(acct(GOLD, date(2019, 1, 1), date(2020, 1, 1)))
    result = evaluate(GOLD, h, [r], ON)
    assert result.status is Status.BONUS_INELIGIBLE
    assert result.bonus_clears_on is None
    assert "you have or had the X Gold" in result.bonus_blocks[0].detail
    assert evaluate(CASH, h, [r], ON).status is Status.ALLOWED
    family = rule(
        RuleType.BONUS_ONCE_PER_LIFETIME, effect="no_bonus", trigger="held", on=["x-gold", "x-cash"]
    )
    assert evaluate(CASH, h, [family], ON).status is Status.BONUS_INELIGIBLE


def test_cooldown_from_bonus_date_open_date_or_close_date() -> None:
    received = rule(
        RuleType.BONUS_COOLDOWN_MONTHS, months=24, trigger="bonus_received", on="this_card"
    )
    h = history(acct(GOLD, date(2025, 1, 1), bonus_received_on=date(2025, 4, 1)))
    assert evaluate(GOLD, h, [received], ON).clears_on == date(2027, 4, 1)
    # Unknown bonus date: counted from the open date.
    unknown = history(acct(GOLD, date(2025, 1, 1)))
    result = evaluate(GOLD, unknown, [received], ON)
    assert result.clears_on == date(2027, 1, 1)
    assert "counted from its open date" in result.blocks[0].detail

    opened = rule(
        RuleType.BONUS_COOLDOWN_MONTHS,
        effect="no_bonus",
        months=48,
        trigger="opened",
        on="this_card",
    )
    assert evaluate(GOLD, unknown, [opened], ON).bonus_clears_on == date(2029, 1, 1)

    held = rule(RuleType.BONUS_COOLDOWN_MONTHS, months=12, trigger="held", on="this_card")
    still_open = evaluate(GOLD, unknown, [held], ON)
    assert still_open.status is Status.BLOCKED
    assert still_open.clears_on is None
    # Last open day 2026-06-30: 12 months from the day after.
    closed = history(acct(GOLD, date(2025, 1, 1), date(2026, 6, 30)))
    assert evaluate(GOLD, closed, [held], ON).clears_on == date(2027, 7, 1)
    long_ago = history(acct(GOLD, date(2015, 1, 1), date(2016, 1, 1)))
    assert evaluate(GOLD, long_ago, [held], ON).status is Status.ALLOWED


def test_not_while_holding_until_closed() -> None:
    r = rule(RuleType.NOT_WHILE_HOLDING, on=["x-gold", "x-cash"])
    h = history(acct(CASH, date(2024, 1, 1)))
    result = evaluate(GOLD, h, [r], ON)
    assert result.status is Status.BLOCKED
    assert result.clears_on is None
    assert "you have the X Cash" in result.blocks[0].detail
    closed = history(acct(CASH, date(2024, 1, 1), date(2026, 1, 1)))
    assert evaluate(GOLD, closed, [r], ON).status is Status.ALLOWED


def test_custom_unverified_and_unreadable_rules_are_cautions() -> None:
    custom = rule(RuleType.CUSTOM)
    unverified = IssuerRule(
        "x-unv",
        "bank-x",
        "X unverified",
        "not_while_holding",
        {"effect": "no_approval", "on": "this_card"},
        ALL_PERSONAL,
        enforced=False,
    )
    broken = rule(RuleType.MAX_OPEN_CARDS, max_open="lots", counts=COUNT_SAME)
    unknown_type = IssuerRule("x-new", "bank-x", "X new", "brand_new_type", {}, ALL_PERSONAL)
    h = history(acct(GOLD, date(2024, 1, 1)))
    result = evaluate(GOLD, h, [custom, unverified, broken, unknown_type], ON)
    assert result.status is Status.ALLOWED
    assert [c.rule.slug for c in result.cautions] == [
        "x-custom",
        "x-unv",
        "x-max_open_cards",
        "x-new",
    ]
    assert result.cautions[2].detail == "We couldn't check this rule."


def test_build_history_matches_applications_to_wallet_cards() -> None:
    cards = [acct(GOLD, date(2025, 3, 1))]
    apps = [
        # Same product, 10 days apart: the wallet card (lends its bonus date).
        Application(date(2025, 2, 19), ApplicationResult.APPROVED, GOLD, date(2025, 5, 1)),
        # Not in the wallet: an account of its own.
        Application(date(2026, 1, 5), ApplicationResult.APPROVED, OTHER),
        # Pending: counted, conservatively.
        Application(date(2026, 11, 1), ApplicationResult.PENDING, Product(None, "Shop card", None)),
        # Denied: only an application date.
        Application(date(2026, 12, 1), ApplicationResult.DENIED, CASH),
    ]
    h = build_history(cards, apps)
    assert len(h.accounts) == 3
    assert h.accounts[0].bonus_received_on == date(2025, 5, 1)
    assert h.last_application() == date(2026, 12, 1)
    assert new_accounts(h, ON, 24, frozenset({CardKind.PERSONAL})) == [
        date(2025, 3, 1),
        date(2026, 1, 5),
        date(2026, 11, 1),
    ]


def test_earliest_allowed_follows_clear_dates() -> None:
    r24 = rule(
        RuleType.MAX_NEW_ACCOUNTS_IN_WINDOW, max_accounts=0, window={"months": 24}, counts=COUNT_ALL
    )
    r6 = rule(RuleType.BONUS_COOLDOWN_MONTHS, months=30, trigger="opened", on=["y-card"])
    h = history(acct(OTHER, date(2025, 1, 15)))
    # 24-month window clears 2027-01-15; the 30-month cooldown 2027-07-15.
    result = earliest_allowed(GOLD, h, [r24, r6], ON, date(2027, 12, 31))
    assert result.on == date(2027, 7, 15)
    assert result.status is Status.ALLOWED
    stuck = earliest_allowed(GOLD, h, [r24, r6], ON, date(2027, 3, 1))
    assert stuck.status is Status.BLOCKED


def test_window_end_months_and_days() -> None:
    assert window_end(date(2025, 1, 31), {"months": 1}) == date(2025, 2, 28)
    assert window_end(date(2025, 1, 31), {"days": 5}) == date(2025, 2, 5)


def test_effects_from_data() -> None:
    r = rule(RuleType.NOT_WHILE_HOLDING, effect="no_bonus", on="this_card")
    hit = evaluate(GOLD, history(acct(GOLD, date(2024, 1, 1))), [r], ON).bonus_blocks[0]
    assert hit.effect is RuleEffect.NO_BONUS
