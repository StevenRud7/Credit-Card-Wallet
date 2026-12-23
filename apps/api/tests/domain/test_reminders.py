"""Reminder rules (reminders.py): every kind, its steps and their boundaries."""

from __future__ import annotations

from datetime import date, timedelta

import pytest

from app.domain.reminders import (
    MAX_KEY_LENGTH,
    ActivationWindow,
    BonusFact,
    CardFacts,
    CardRef,
    Reminder,
    ReminderKind,
    due,
    upcoming,
)
from app.domain.signup_bonus import bonus_progress
from app.domain.types import (
    Credit,
    CreditFrequency,
    Fee,
    ResetBasis,
    RotatingQuarter,
    SignupBonus,
    Transaction,
    WalletCard,
)
from tests.domain.builders import base, card, ctx, rule, spend, wallet_card

K = ReminderKind
REF = CardRef(user_card_id="11111111-1111-1111-1111-111111111111", slug="c", name="Test Card")


def facts(wc: WalletCard, **kw: object) -> CardFacts:
    return CardFacts(ref=REF, wallet_card=wc, **kw)  # type: ignore[arg-type]


def kinds(found: list[Reminder], kind: K) -> list[Reminder]:
    return [r for r in found if r.kind is kind]


# ---- Sign-up bonus deadline ----

OPENED = date(2026, 1, 1)
BONUS = SignupBonus(300000, 90, cents=20000)  # deadline 2026-03-31


def bonus_facts(
    today: date, spent_dollars: int = 0, *, received: bool = False, opened: date = OPENED
) -> CardFacts:
    wc = wallet_card(card(base(), signup_bonuses=(BONUS,)), REF.user_card_id, opened=opened)
    txns = [Transaction("t", spend(opened, spent_dollars), wc.id)] if spent_dollars else []
    progress = bonus_progress(wc, txns, ctx(), today)
    return facts(wc, bonus=BonusFact(progress, opened, received=received))


def test_bonus_steps_are_30_14_7_3_1_days_before_the_deadline() -> None:
    today = date(2026, 2, 1)
    found = kinds(upcoming([bonus_facts(today)], today, 90), K.SIGNUP_BONUS_DEADLINE)
    assert [r.notify_on for r in found] == [
        date(2026, 3, 1),
        date(2026, 3, 17),
        date(2026, 3, 24),
        date(2026, 3, 28),
        date(2026, 3, 30),
    ]
    assert {r.due_on for r in found} == {date(2026, 3, 31)}
    assert len({r.dedupe_key for r in found}) == 5
    assert len({r.subject for r in found}) == 1
    assert found[0].title == "Sign-up bonus: 30 days left"
    assert found[-1].title == "Sign-up bonus: 1 day left"
    assert "Test Card" in found[0].body
    assert "Mar 31" in found[0].body
    assert found[0].href == f"/wallet/{REF.user_card_id}?tab=bonus"


def test_bonus_window_boundaries() -> None:
    today = date(2026, 3, 1)  # exactly the 30-day step
    found = kinds(upcoming([bonus_facts(today)], today, 0), K.SIGNUP_BONUS_DEADLINE)
    assert [r.notify_on for r in found] == [today]
    # The day after a step: it's gone from upcoming.
    later = date(2026, 3, 2)
    found = kinds(upcoming([bonus_facts(later)], later, 15), K.SIGNUP_BONUS_DEADLINE)
    assert [r.notify_on for r in found] == [date(2026, 3, 17)]


def test_no_bonus_reminder_once_met_received_or_missed() -> None:
    today = date(2026, 2, 1)
    assert kinds(upcoming([bonus_facts(today, 3000)], today, 90), K.SIGNUP_BONUS_DEADLINE) == []
    assert (
        kinds(upcoming([bonus_facts(today, received=True)], today, 90), K.SIGNUP_BONUS_DEADLINE)
        == []
    )
    after = date(2026, 4, 1)
    assert kinds(upcoming([bonus_facts(after)], after, 90), K.SIGNUP_BONUS_DEADLINE) == []
    assert kinds(due([bonus_facts(after)], after), K.SIGNUP_BONUS_DEADLINE) == []


def test_bonus_steps_before_the_offer_starts_are_skipped() -> None:
    short = SignupBonus(50000, 10, cents=5000)  # Jan 1 - Jan 10
    wc = wallet_card(card(base(), signup_bonuses=(short,)), REF.user_card_id, opened=OPENED)
    progress = bonus_progress(wc, [], ctx(), OPENED)
    found = upcoming([facts(wc, bonus=BonusFact(progress, OPENED))], OPENED, 30)
    assert [r.notify_on for r in found] == [date(2026, 1, 3), date(2026, 1, 7), date(2026, 1, 9)]


def test_due_bonus_is_the_latest_step_worded_as_of_today() -> None:
    today = date(2026, 3, 26)  # 5 days left: the 7-day step is the latest passed
    found = due([bonus_facts(today)], today)
    assert len(found) == 1
    assert found[0].notify_on == date(2026, 3, 24)
    assert found[0].dedupe_key.endswith(":7d")
    assert found[0].title == "Sign-up bonus: 5 days left"
    # On the deadline itself: still due, "last day".
    last = date(2026, 3, 31)
    assert due([bonus_facts(last)], last)[0].title == "Sign-up bonus: Last day"


# ---- Credits ----

MONTHLY = Credit("dining", "Dining credit", 1000, CreditFrequency.MONTHLY)


def credit_facts(usage: dict[tuple[str, date], int] | None = None, **kw: object) -> CardFacts:
    wc = wallet_card(card(base(), credits=(MONTHLY,)), REF.user_card_id, opened=OPENED, **kw)
    return facts(wc, usage=usage or {})


def test_credit_reminds_7_days_before_reset_for_each_period() -> None:
    today = date(2026, 5, 10)
    found = kinds(upcoming([credit_facts()], today, 45), K.CREDIT_RESET)
    # May resets Jun 1 -> notify May 25; June resets Jul 1 -> notify Jun 24 (inside 45 days).
    assert [(r.notify_on, r.due_on) for r in found] == [
        (date(2026, 5, 25), date(2026, 5, 31)),
        (date(2026, 6, 24), date(2026, 6, 30)),
    ]
    assert found[0].title == "Use your $10 Dining credit"
    assert "resets on Jun 1" in found[0].body
    assert "by May 31 (in 6 days)" in found[0].body
    assert found[0].href.endswith("?tab=credits")


def test_credit_used_up_or_locked_is_skipped() -> None:
    today = date(2026, 5, 10)
    used = credit_facts({("dining", date(2026, 5, 1)): 1000})
    assert [r.due_on for r in upcoming([used], today, 45)] == [date(2026, 6, 30)]
    locked_credit = Credit("hotel", "Hotel credit", 5000, CreditFrequency.ANNUAL)
    locked = Credit(
        "hotel", "Hotel credit", 5000, CreditFrequency.ANNUAL, unlock_spend_cents=1_000_000
    )
    for c, expected in ((locked_credit, 1), (locked, 0)):
        wc = wallet_card(card(base(), credits=(c,)), REF.user_card_id, opened=OPENED)
        dec = date(2026, 12, 20)
        assert len(upcoming([facts(wc)], dec, 30)) == expected


def test_credit_boundary_days() -> None:
    # Exactly 7 days before the reset is the step; the day after it is only in `due`.
    assert [r.notify_on for r in upcoming([credit_facts()], date(2026, 5, 25), 0)] == [
        date(2026, 5, 25)
    ]
    assert upcoming([credit_facts()], date(2026, 5, 26), 0) == []
    found = due([credit_facts()], date(2026, 5, 31))
    assert len(found) == 1
    assert "today" in found[0].body
    assert due([credit_facts()], date(2026, 5, 24)) == []


def test_partly_used_credit_still_reminds() -> None:
    partly = credit_facts({("dining", date(2026, 5, 1)): 400})
    assert len(due([partly], date(2026, 5, 27))) == 1


def test_cardmember_year_credit_resets_on_the_anniversary() -> None:
    c = Credit("travel", "Travel credit", 30000, CreditFrequency.ANNUAL, ResetBasis.CARDMEMBER_YEAR)
    wc = wallet_card(card(base(), credits=(c,)), REF.user_card_id, opened=date(2025, 7, 15))
    found = upcoming([facts(wc)], date(2026, 7, 1), 30)
    assert [(r.notify_on, r.due_on) for r in found] == [(date(2026, 7, 8), date(2026, 7, 14))]


# ---- Annual fee ----


def fee_facts(opened: date, fee: Fee, closed: date | None = None) -> CardFacts:
    wc = wallet_card(card(base(), fees=(fee,)), REF.user_card_id, opened=opened, closed_on=closed)
    return facts(wc)


def test_annual_fee_30_days_before_the_anniversary() -> None:
    f = fee_facts(date(2025, 3, 10), Fee(9500))
    found = upcoming([f], date(2026, 2, 1), 60)
    assert [(r.kind, r.notify_on, r.due_on) for r in found] == [
        (K.ANNUAL_FEE_UPCOMING, date(2026, 2, 8), date(2026, 3, 10))
    ]
    assert "$95 annual fee" in found[0].body
    assert "in 30 days" in found[0].body
    assert found[0].href.endswith("?tab=fee-check")
    # Boundaries: the step day itself, and the due day (a fee posting today is upcoming).
    assert len(upcoming([f], date(2026, 2, 8), 0)) == 1
    assert upcoming([f], date(2026, 2, 9), 0) == []
    assert "today" in due([f], date(2026, 3, 10))[0].body
    assert due([f], date(2026, 2, 7)) == []
    assert due([f], date(2026, 3, 11)) == []


def test_no_fee_reminder_for_a_free_card_or_a_waived_year_or_a_closed_card() -> None:
    assert upcoming([fee_facts(date(2025, 3, 10), Fee(0))], date(2026, 2, 1), 60) == []
    # First-year fee waived but the fee for year 2 is what's coming up: still reminds.
    waived = fee_facts(date(2025, 3, 10), Fee(9500, first_year_fee_cents=0))
    assert len(upcoming([waived], date(2026, 2, 1), 60)) == 1
    # A fee going to $0 from the anniversary on: nothing to remind.
    to_zero = card(
        base(),
        fees=(Fee(9500, valid_to=date(2026, 1, 1)), Fee(0, valid_from=date(2026, 1, 1))),
    )
    wc = wallet_card(to_zero, REF.user_card_id, opened=date(2025, 3, 10))
    assert upcoming([facts(wc)], date(2026, 2, 1), 60) == []
    closing = fee_facts(date(2025, 3, 10), Fee(9500), closed=date(2026, 3, 1))
    assert upcoming([closing], date(2026, 2, 1), 60) == []


def test_fee_on_a_feb_29_open_date_posts_feb_28() -> None:
    f = fee_facts(date(2024, 2, 29), Fee(25000))
    assert [r.due_on for r in upcoming([f], date(2027, 1, 15), 30)] == [date(2027, 2, 28)]


# ---- Rotating activation ----

ROT_RULE = rule("rotating", 5, requires_activation=True)


def rotating_facts(
    quarter: RotatingQuarter,
    window: ActivationWindow | None = None,
    activations: frozenset[tuple[int, int]] = frozenset(),
    rotating_rule: object = ROT_RULE,
) -> CardFacts:
    terms = card(base(), rotating_rule, rotating=(quarter,))  # type: ignore[arg-type]
    wc = wallet_card(terms, REF.user_card_id, opened=date(2025, 1, 1), activations=activations)
    windows = {(quarter.year, quarter.quarter): window} if window else {}
    return facts(wc, activation_windows=windows)


Q1 = RotatingQuarter(2027, 1, frozenset({"groceries"}))
CHASE = ActivationWindow(date(2026, 12, 15), date(2027, 3, 14))


def test_rotating_announced_and_7_days_before_the_deadline() -> None:
    found = upcoming([rotating_facts(Q1, CHASE)], date(2026, 12, 1), 120)
    assert [(r.notify_on, r.due_on) for r in found] == [
        (date(2026, 12, 15), date(2027, 3, 14)),
        (date(2027, 3, 7), date(2027, 3, 14)),
    ]
    assert found[0].dedupe_key.endswith(":announced")
    assert found[0].title == "Activate your Q1 2027 categories"
    assert found[0].href == f"/wallet/{REF.user_card_id}"


def test_rotating_without_a_published_window_uses_the_quarter() -> None:
    found = upcoming([rotating_facts(Q1)], date(2026, 12, 20), 120)
    assert [(r.notify_on, r.due_on) for r in found] == [
        (date(2027, 1, 1), date(2027, 3, 31)),
        (date(2027, 3, 24), date(2027, 3, 31)),
    ]


def test_rotating_skipped_when_activated_or_not_required() -> None:
    assert (
        upcoming([rotating_facts(Q1, CHASE, frozenset({(2027, 1)}))], date(2026, 12, 1), 120) == []
    )
    no_activation = rule("rotating", 5)
    assert (
        upcoming([rotating_facts(Q1, CHASE, rotating_rule=no_activation)], date(2026, 12, 1), 120)
        == []
    )
    # Your own quarter terms can say activation isn't needed (or is).
    mine = RotatingQuarter(
        2027, 1, frozenset({"gas"}), requires_activation=False, user_defined=True
    )
    assert upcoming([rotating_facts(mine)], date(2026, 12, 1), 120) == []


def test_rotating_due_catches_up_and_stops_after_the_deadline() -> None:
    f = rotating_facts(Q1, CHASE)
    assert [r.dedupe_key.rsplit(":", 1)[1] for r in due([f], date(2027, 1, 5))] == ["announced"]
    assert [r.dedupe_key.rsplit(":", 1)[1] for r in due([f], date(2027, 3, 10))] == ["7d"]
    assert "today" in due([f], date(2027, 3, 14))[0].body
    assert due([f], date(2027, 3, 15)) == []
    assert due([f], date(2026, 12, 14)) == []


# ---- General ----


def test_closed_cards_get_nothing_and_output_is_sorted() -> None:
    closed = wallet_card(
        card(base(), credits=(MONTHLY,), fees=(Fee(9500),)),
        REF.user_card_id,
        opened=OPENED,
        closed_on=date(2026, 5, 1),
    )
    assert upcoming([facts(closed)], date(2026, 5, 10), 90) == []
    mixed = [credit_facts(), fee_facts(date(2025, 6, 20), Fee(9500))]
    found = upcoming(mixed, date(2026, 5, 10), 30)
    assert [r.notify_on for r in found] == sorted(r.notify_on for r in found)
    assert {r.kind for r in found} == {K.CREDIT_RESET, K.ANNUAL_FEE_UPCOMING}


def test_long_keys_are_hashed_to_fit() -> None:
    long_key = Credit("k" * 100, "Long credit", 1000, CreditFrequency.MONTHLY)
    wc = wallet_card(card(base(), credits=(long_key,)), REF.user_card_id, opened=OPENED)
    found = upcoming([facts(wc)], date(2026, 5, 10), 30)
    assert found
    assert all(len(r.dedupe_key) <= MAX_KEY_LENGTH for r in found)
    assert found[0].dedupe_key.startswith("credit_reset:")


def test_negative_days_is_an_error() -> None:
    with pytest.raises(ValueError, match="negative"):
        upcoming([], date(2026, 1, 1), -1)


def test_upcoming_is_deterministic() -> None:
    today = date(2026, 2, 1)
    cards = [bonus_facts(today), credit_facts(), fee_facts(date(2025, 3, 10), Fee(9500))]
    assert upcoming(cards, today, 60) == upcoming(cards, today, 60)
    assert all(r.notify_on - today <= timedelta(days=60) for r in upcoming(cards, today, 60))
