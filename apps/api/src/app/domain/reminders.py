"""Reminders: sign-up bonus deadlines, credits about to reset, annual fees coming up and
rotating categories to activate (PROJECT_BRIEF.md 4.4, 14).

A pure function from wallet facts to dated reminders. The server computes them; the phone
schedules them as local notifications (`upcoming`), and a daily job turns the ones that are
due into in-app notices (`due`). Wording is plain and names only the card (never a
nickname, an amount you spent, or anything else about you).

Every reminder belongs to a SUBJECT (one deadline: a bonus window, a credit period, a fee
date, a rotating quarter) and has one or more STEPS (when to remind). Each step has its own
`dedupe_key`, so a step is delivered at most once.

Rules (all dates are calendar dates in the user's time zone):
  signup_bonus_deadline
    A card with a sign-up bonus offer (the catalog's, or your own tracker terms) whose
    minimum spend isn't met yet: the engine's `bonus_progress` says on track or at risk
    (not met, not missed) and you haven't marked it received. Due on the deadline (the
    last qualifying day). Steps: 30, 14, 7, 3 and 1 days before the deadline. A step that
    falls before the offer's start date is skipped.
  credit_reset
    A statement credit with money left in a period (not spend-locked, not used up, per the
    credits engine's `credit_status` and your recorded usage). The period ends the day
    before its reset (`period_end`, exclusive); due on that last day. One step: 7 days
    before the reset. The current period and, for scheduling ahead, later periods (whose
    usage is what you've recorded so far, usually none).
  annual_fee_upcoming
    An open card whose next annual fee (the fee engine's `next_fee_date` and
    `fee_for_year`: the cardmember anniversary, first-year fees and fee changes included)
    is more than $0. Due on the anniversary; one step 30 days before. A fee posting today
    still counts as upcoming today.
  rotating_activation
    A rotating quarter in the card's calendar (the catalog's, or your own quarter terms)
    that needs activation (`earn.activation_needed`) and isn't activated. Due on the
    activation deadline, or the quarter's last day when there's none. Steps: "announced"
    on the day activation opens (the quarter's first day when the issuer publishes no
    start), and 7 days before the deadline (skipped if that's not after the announcement).

Delivery
  `upcoming(cards, today, days)`: every step with today <= notify_on <= today + days,
  worded as of its notify_on ("in 7 days").
  `due(cards, today)`: for each subject still open (today <= due_on), the latest step with
  notify_on <= today, worded as of today. A day the job missed is caught up, and a subject
  that starts mid-window (a card added 5 days before its bonus deadline) gets one notice
  for the step it's in rather than one per missed step.

Only open cards get reminders (open on the reminder's due date).
"""

from __future__ import annotations

import hashlib
from collections.abc import Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date, timedelta
from enum import StrEnum

from app.domain.best_card import format_usd
from app.domain.credits import CreditUsage, credit_period, credit_status
from app.domain.earn import activation_needed
from app.domain.fees import cardmember_year_index, fee_for_year, next_fee_date
from app.domain.periods import add_months
from app.domain.signup_bonus import BonusProgress, BonusStatus
from app.domain.types import EarnMatchType, Transaction, WalletCard, in_effect

BONUS_STEPS_DAYS = (30, 14, 7, 3, 1)
CREDIT_STEP_DAYS = 7
FEE_STEP_DAYS = 30
ROTATING_DEADLINE_STEP_DAYS = 7
# `notifications.dedupe_key` is VARCHAR(100).
MAX_KEY_LENGTH = 100


class ReminderKind(StrEnum):
    SIGNUP_BONUS_DEADLINE = "signup_bonus_deadline"
    CREDIT_RESET = "credit_reset"
    ANNUAL_FEE_UPCOMING = "annual_fee_upcoming"
    ROTATING_ACTIVATION = "rotating_activation"


@dataclass(frozen=True, slots=True)
class CardRef:
    """The wallet card a reminder is about: its id and the catalog card's slug and name."""

    user_card_id: str
    slug: str
    name: str


@dataclass(frozen=True, slots=True)
class BonusFact:
    """A card's sign-up bonus as the engine tracks it (`bonus_progress`)."""

    progress: BonusProgress
    started_on: date
    received: bool = False


@dataclass(frozen=True, slots=True)
class ActivationWindow:
    """When the issuer lets you activate a rotating quarter (None = not published)."""

    starts_on: date | None = None
    deadline_on: date | None = None


@dataclass(frozen=True, slots=True)
class CardFacts:
    ref: CardRef
    wallet_card: WalletCard
    # Credits used per (credit key, period start), and the holder's transactions (for
    # spend-unlocked credits).
    usage: CreditUsage = field(default_factory=dict)
    transactions: tuple[Transaction, ...] = ()
    bonus: BonusFact | None = None
    # (year, quarter) -> activation window, from the catalog's rotating calendar.
    activation_windows: Mapping[tuple[int, int], ActivationWindow] = field(default_factory=dict)


@dataclass(frozen=True, slots=True)
class Reminder:
    kind: ReminderKind
    dedupe_key: str
    # Groups the steps of one deadline.
    subject: str
    due_on: date
    notify_on: date
    title: str
    body: str
    # A web route (the app maps it to its own route).
    href: str
    card: CardRef


@dataclass(frozen=True, slots=True)
class _Step:
    key: str
    notify_on: date


@dataclass(frozen=True, slots=True)
class _Subject:
    kind: ReminderKind
    key: str
    card: CardRef
    due_on: date
    steps: tuple[_Step, ...]
    href: str
    # (as of) -> (title, body)
    words: _Words


class _Words:
    """Builds a subject's title and body as of a date (so "in N days" stays true)."""

    def __init__(self, kind: ReminderKind, card: CardRef, due_on: date, detail: str) -> None:
        self.kind = kind
        self.card = card
        self.due_on = due_on
        self.detail = detail

    def __call__(self, as_of: date) -> tuple[str, str]:
        days = (self.due_on - as_of).days
        when = _when(days)
        name = self.card.name
        on = _day(self.due_on)
        match self.kind:
            case ReminderKind.SIGNUP_BONUS_DEADLINE:
                left = "Last day" if days <= 0 else f"{days} {'day' if days == 1 else 'days'} left"
                return (
                    f"Sign-up bonus: {left}",
                    f"Reach the minimum spend on your {name} by {on} to earn its sign-up bonus.",
                )
            case ReminderKind.CREDIT_RESET:
                reset = _day(self.due_on + timedelta(days=1))
                return (
                    f"Use your {self.detail}",
                    f"Your {self.detail} on your {name} resets on {reset}. "
                    f"Use what's left by {on} ({when}).",
                )
            case ReminderKind.ANNUAL_FEE_UPCOMING:
                return (
                    "Annual fee coming up",
                    f"The {self.detail} annual fee on your {name} is due around {on} ({when}). "
                    "Check whether the card still earns its fee.",
                )
            case ReminderKind.ROTATING_ACTIVATION:
                return (
                    f"Activate your {self.detail} categories",
                    f"Activate the {self.detail} bonus categories on your {name} by {on} "
                    f"({when}) to earn the bonus rate.",
                )


def _day(on: date) -> str:
    return f"{on:%b} {on.day}"


def _when(days: int) -> str:
    if days <= 0:
        return "today"
    if days == 1:
        return "tomorrow"
    return f"in {days} days"


def _key(*parts: str) -> str:
    raw = ":".join(parts)
    if len(raw) <= MAX_KEY_LENGTH:
        return raw
    digest = hashlib.sha256(raw.encode()).hexdigest()[:40]
    return f"{parts[0]}:{digest}"


def _href(card: CardRef, tab: str | None) -> str:
    base = f"/wallet/{card.user_card_id}"
    return f"{base}?tab={tab}" if tab else base


# ---- Rules ----


def _bonus(facts: CardFacts) -> Iterator[_Subject]:
    bonus = facts.bonus
    if bonus is None or bonus.received:
        return
    progress = bonus.progress
    if progress.status not in (BonusStatus.ON_TRACK, BonusStatus.AT_RISK):
        return
    if progress.met_on is not None or progress.remaining_cents <= 0:
        return
    due_on = progress.deadline
    if not facts.wallet_card.is_open_on(due_on):
        return
    kind = ReminderKind.SIGNUP_BONUS_DEADLINE
    subject = _key(kind, facts.ref.user_card_id, due_on.isoformat())
    steps = tuple(
        _Step(_key(kind, facts.ref.user_card_id, due_on.isoformat(), f"{n}d"), notify_on)
        for n in BONUS_STEPS_DAYS
        if (notify_on := due_on - timedelta(days=n)) >= bonus.started_on
    )
    if steps:
        yield _Subject(
            kind,
            subject,
            facts.ref,
            due_on,
            steps,
            _href(facts.ref, "bonus"),
            _Words(kind, facts.ref, due_on, ""),
        )


def _credits(facts: CardFacts, today: date, until: date) -> Iterator[_Subject]:
    """Credit periods from today's on, while their reminder could fall on or before
    `until`."""
    wc = facts.wallet_card
    kind = ReminderKind.CREDIT_RESET
    for credit in wc.card.credits:
        on = max(today, wc.opened_on)
        while True:
            if not in_effect(credit.valid_from, credit.valid_to, on) or not wc.is_open_on(on):
                break
            start, end = credit_period(credit, on, wc.opened_on)
            notify_on = end - timedelta(days=CREDIT_STEP_DAYS)
            if notify_on > until:
                break
            status = credit_status(wc, credit, on, facts.usage, facts.transactions)
            due_on = end - timedelta(days=1)
            if not status.locked and status.left_cents > 0 and wc.is_open_on(due_on):
                subject = _key(kind, facts.ref.user_card_id, credit.key, start.isoformat())
                detail = f"{format_usd(credit.amount_cents)} {credit.name}"
                yield _Subject(
                    kind,
                    subject,
                    facts.ref,
                    due_on,
                    (_Step(subject, max(notify_on, start)),),
                    _href(facts.ref, "credits"),
                    _Words(kind, facts.ref, due_on, detail),
                )
            on = end


def _fee(facts: CardFacts, today: date) -> Iterator[_Subject]:
    wc = facts.wallet_card
    if not wc.is_open_on(today):
        return
    # As of yesterday, so a fee posting today is still "upcoming" today.
    as_of = max(wc.opened_on, today - timedelta(days=1))
    due_on = next_fee_date(wc, as_of)
    if due_on is None:
        return
    year_index = cardmember_year_index(wc.opened_on, as_of) + 1
    fee = fee_for_year(wc.card, wc.opened_on, year_index)
    if fee <= 0:
        return
    kind = ReminderKind.ANNUAL_FEE_UPCOMING
    subject = _key(kind, facts.ref.user_card_id, due_on.isoformat())
    yield _Subject(
        kind,
        subject,
        facts.ref,
        due_on,
        (_Step(subject, due_on - timedelta(days=FEE_STEP_DAYS)),),
        _href(facts.ref, "fee-check"),
        _Words(kind, facts.ref, due_on, format_usd(fee)),
    )


def _quarter_bounds(year: int, quarter: int) -> tuple[date, date]:
    start = date(year, 3 * (quarter - 1) + 1, 1)
    return start, add_months(start, 3) - timedelta(days=1)


def _rotating(facts: CardFacts, today: date) -> Iterator[_Subject]:
    wc = facts.wallet_card
    kind = ReminderKind.ROTATING_ACTIVATION
    for rq in wc.card.rotating:
        if (rq.year, rq.quarter) in wc.activations:
            continue
        first, last = _quarter_bounds(rq.year, rq.quarter)
        rule = next(
            (
                r
                for r in wc.card.earn_rules
                if r.match_type is EarnMatchType.ROTATING
                and in_effect(r.valid_from, r.valid_to, first)
            ),
            None,
        )
        if rule is None or not activation_needed(rule, rq):
            continue
        window = facts.activation_windows.get((rq.year, rq.quarter), ActivationWindow())
        due_on = window.deadline_on or last
        if due_on < today or not wc.is_open_on(due_on):
            continue
        opens = window.starts_on or first
        label = f"Q{rq.quarter} {rq.year}"
        subject = _key(kind, facts.ref.user_card_id, f"{rq.year}q{rq.quarter}")
        steps = [_Step(_key(subject, "announced"), opens)]
        deadline_step = due_on - timedelta(days=ROTATING_DEADLINE_STEP_DAYS)
        if deadline_step > opens:
            steps.append(_Step(_key(subject, f"{ROTATING_DEADLINE_STEP_DAYS}d"), deadline_step))
        yield _Subject(
            kind,
            subject,
            facts.ref,
            due_on,
            tuple(steps),
            _href(facts.ref, None),
            _Words(kind, facts.ref, due_on, label),
        )


def _subjects(cards: Iterable[CardFacts], today: date, until: date) -> Iterator[_Subject]:
    for facts in cards:
        if not facts.wallet_card.is_open_on(today):
            continue
        yield from _bonus(facts)
        yield from _credits(facts, today, until)
        yield from _fee(facts, today)
        yield from _rotating(facts, today)


def _reminder(subject: _Subject, step: _Step, as_of: date) -> Reminder:
    title, body = subject.words(as_of)
    return Reminder(
        kind=subject.kind,
        dedupe_key=step.key,
        subject=subject.key,
        due_on=subject.due_on,
        notify_on=step.notify_on,
        title=title,
        body=body,
        href=subject.href,
        card=subject.card,
    )


def _order(reminders: Iterable[Reminder]) -> list[Reminder]:
    return sorted(reminders, key=lambda r: (r.notify_on, r.due_on, r.kind.value, r.dedupe_key))


def upcoming(cards: Sequence[CardFacts], today: date, days: int) -> list[Reminder]:
    """Every reminder step from today through `today + days` (inclusive), for scheduling."""
    if days < 0:
        raise ValueError("days can't be negative")
    until = today + timedelta(days=days)
    return _order(
        _reminder(subject, step, step.notify_on)
        for subject in _subjects(cards, today, until)
        for step in subject.steps
        if today <= step.notify_on <= until and step.notify_on <= subject.due_on
    )


def due(cards: Sequence[CardFacts], today: date) -> list[Reminder]:
    """The reminder to show in the app today for each open subject: its latest step on
    or before today (worded as of today)."""
    out: list[Reminder] = []
    for subject in _subjects(cards, today, today):
        if subject.due_on < today:
            continue
        passed = [s for s in subject.steps if s.notify_on <= today]
        if passed:
            latest = max(passed, key=lambda s: s.notify_on)
            out.append(_reminder(subject, latest, today))
    return _order(out)
