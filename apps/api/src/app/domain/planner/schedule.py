"""The next-card schedule (PROJECT_BRIEF.md 4.3, 8.12): which card to get, and when.

For one household member, month by month over the next 12-24 months (the first month
starts on `as_of`):

1. Plan limits move the month's earliest application date forward:
   - spacing: `spacing_days` after the member's last application (or new card);
   - yearly limit: fewer than `max_new_per_year` new cards in the 12 months before it;
   - loan pause: no new cards from `pause_months` before the loan date through the loan
     date itself (then the pause is over).
   If that date is past the month's end, the month has no pick.
2. Each candidate gets its own earliest date in the month from the issuer rules
   (`rules.earliest_allowed`: blocks that clear inside the month are followed).
3. Planner value (first-year view, so bonuses count):
   marginal yearly rewards - first-year fee + credits and awards at the usage % + the
   sign-up bonus, counted only when it is reachable and the rules would pay it.
   A bonus is reachable when the member's projected yearly spending x window days >=
   minimum spend x 365 (the same test as fit).
4. The month's pick is the candidate with the highest planner value (> 0; ties by slug).
   Skipped: candidates still blocked, below the card's score range (only when both the
   card and the member have a known range), and candidates whose bonus is reachable but
   not paid yet and will be paid again within the horizon ("wait for the bonus").
5. A pick is added to the member's history (it counts for later rules, spacing and the
   yearly limit) and the candidates are valued again with it in the wallet, so a card
   that overlaps a planned one drops down.

At most one card a month. Every pick gets a plain-language "why"; every candidate gets
"why not now" lines when it isn't the pick for the first month.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal
from enum import StrEnum

from app.domain.best_card import format_usd
from app.domain.periods import add_months
from app.domain.planner.rules import (
    Eligibility,
    History,
    IssuerRule,
    Product,
    RuleHit,
    Status,
    applies_to,
    earliest_allowed,
    evaluate,
)

# Score ranges, lowest first ("unknown" / None: don't filter).
SCORE_ORDER = ("<580", "580-669", "670-739", "740-799", "800+")
DEFAULT_PAUSE_MONTHS = 6
DEFAULT_MAX_PER_YEAR = 4
DEFAULT_SPACING_DAYS = 90
DAY = timedelta(days=1)


@dataclass(frozen=True, slots=True)
class PlannerSettings:
    score_range: str | None = None
    loan_date: date | None = None
    loan_type: str | None = None
    pause_months: int = DEFAULT_PAUSE_MONTHS
    max_new_per_year: int = DEFAULT_MAX_PER_YEAR
    spacing_days: int = DEFAULT_SPACING_DAYS

    def __post_init__(self) -> None:
        if self.pause_months < 0 or self.max_new_per_year < 0 or self.spacing_days < 0:
            raise ValueError("planner settings can't be negative")


@dataclass(frozen=True, slots=True)
class BonusOffer:
    value_cents: Decimal
    min_spend_cents: int
    window_days: int


@dataclass(frozen=True, slots=True)
class CandidateValue:
    """What a candidate adds to the member's wallet (from fit), per year."""

    marginal_rewards_cents: Decimal
    annual_fee_cents: int
    first_year_fee_cents: int
    benefits_cents: Decimal = Decimal(0)
    bonus: BonusOffer | None = None
    # Where it earns more than the member's cards, naming them (fit.Fit.highlights).
    highlights: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class Candidate:
    product: Product
    # The lowest score range the card is meant for, when the card data has one.
    min_score_range: str | None = None


# Values of every not-yet-picked candidate, given the slugs picked so far (in order).
type Valuer = Callable[[tuple[str, ...]], Mapping[str, CandidateValue]]


class LimitKind(StrEnum):
    SPACING = "spacing"
    YEARLY_LIMIT = "yearly_limit"
    LOAN_PAUSE = "loan_pause"


class MonthStatus(StrEnum):
    PICK = "pick"
    # Open for applications, but no candidate is worth it or allowed.
    NO_PICK = "no_pick"
    SPACING = "spacing"
    YEARLY_LIMIT = "yearly_limit"
    LOAN_PAUSE = "loan_pause"


@dataclass(frozen=True, slots=True)
class Limit:
    kind: LimitKind
    until: date
    text: str


@dataclass(frozen=True, slots=True)
class Pick:
    slug: str
    name: str
    issuer: str | None
    apply_on: date
    value_cents: Decimal
    marginal_rewards_cents: Decimal
    annual_fee_cents: int
    first_year_fee_cents: int
    benefits_cents: Decimal
    # The bonus counted in `value_cents` (0 when not reachable or not paid).
    bonus_cents: Decimal
    bonus_reachable: bool | None
    why: tuple[str, ...]
    cautions: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class CandidateMonth:
    slug: str
    status: Status
    clears_on: date | None
    rules: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class MonthPlan:
    month: date
    status: MonthStatus
    # The earliest date an application fits the plan limits (may be after the month).
    opens_on: date
    pick: Pick | None
    notes: tuple[str, ...]
    candidates: tuple[CandidateMonth, ...]


@dataclass(frozen=True, slots=True)
class CandidateSummary:
    slug: str
    name: str
    issuer: str | None
    # Rules on `as_of`, before any planned card.
    status: Status
    clears_on: date | None
    bonus_clears_on: date | None
    # Planner value on `as_of` (0 when not valued).
    value_cents: Decimal
    bonus_reachable: bool | None
    planned_on: date | None
    why_not_now: tuple[str, ...]
    cautions: tuple[str, ...]
    blocks: tuple[RuleHit, ...]
    bonus_blocks: tuple[RuleHit, ...]


@dataclass(frozen=True, slots=True)
class Plan:
    as_of: date
    months: tuple[MonthPlan, ...]
    candidates: tuple[CandidateSummary, ...]
    pause: tuple[date, date] | None
    yearly_spend_cents: int
    notes: tuple[str, ...]

    @property
    def picks(self) -> tuple[Pick, ...]:
        return tuple(m.pick for m in self.months if m.pick is not None)


# ---------------------------------------------------------------- helpers


def about_usd(cents: Decimal | int) -> str:
    """Whole dollars, half up ("$1,235")."""
    dollars = (Decimal(cents) / 100).quantize(Decimal(1), rounding=ROUND_HALF_UP)
    return format_usd(dollars * 100)


def month_label(on: date) -> str:
    return f"{on:%B} {on.year}"


def pause_window(settings: PlannerSettings, as_of: date) -> tuple[date, date] | None:
    """(first paused day, loan date), or None when there's no loan ahead."""
    if settings.loan_date is None or settings.loan_date < as_of:
        return None
    return add_months(settings.loan_date, -settings.pause_months), settings.loan_date


def score_ok(settings: PlannerSettings, candidate: Candidate) -> bool:
    mine, needed = settings.score_range, candidate.min_score_range
    if mine not in SCORE_ORDER or needed not in SCORE_ORDER:
        return True
    return SCORE_ORDER.index(mine) >= SCORE_ORDER.index(needed)


def bonus_reachable(bonus: BonusOffer, yearly_spend_cents: int) -> bool:
    return yearly_spend_cents * bonus.window_days >= bonus.min_spend_cents * 365


def spend_in_window(bonus: BonusOffer, yearly_spend_cents: int) -> Decimal:
    return Decimal(yearly_spend_cents) * bonus.window_days / 365


def planner_value(value: CandidateValue, with_bonus: bool) -> Decimal:
    total = value.marginal_rewards_cents - value.first_year_fee_cents + value.benefits_cents
    if with_bonus and value.bonus is not None:
        total += value.bonus.value_cents
    return total


def _limits(
    history: History, settings: PlannerSettings, pause: tuple[date, date] | None, start: date
) -> tuple[date, list[Limit]]:
    """The earliest date on or after `start` that fits spacing, the yearly limit and the
    loan pause, and the limits that moved it."""
    on = start
    moved: dict[LimitKind, Limit] = {}
    if settings.max_new_per_year == 0:
        never = date.max
        return never, [Limit(LimitKind.YEARLY_LIMIT, never, "You set 0 new cards a year.")]
    for _ in range(50):
        before = on
        last = history.last_application()
        if last is not None and settings.spacing_days:
            ready = last + timedelta(days=settings.spacing_days)
            if ready > on:
                on = ready
                moved[LimitKind.SPACING] = Limit(
                    LimitKind.SPACING,
                    ready,
                    f"Spacing: {settings.spacing_days} days after your last application "
                    f"({last.isoformat()}), so not before {ready.isoformat()}.",
                )
        opens = sorted(
            a.opened_on
            for a in history.accounts
            if a.counts_toward_new_accounts and a.opened_on <= on < add_months(a.opened_on, 12)
        )
        if len(opens) >= settings.max_new_per_year:
            ready = add_months(opens[len(opens) - settings.max_new_per_year], 12)
            if ready > on:
                on = ready
                moved[LimitKind.YEARLY_LIMIT] = Limit(
                    LimitKind.YEARLY_LIMIT,
                    ready,
                    f"Yearly limit: {len(opens)} new cards in the last 12 months (your limit is "
                    f"{settings.max_new_per_year}), so not before {ready.isoformat()}.",
                )
        if pause is not None and pause[0] <= on <= pause[1]:
            on = pause[1] + DAY
            loan = settings.loan_type or "loan"
            moved[LimitKind.LOAN_PAUSE] = Limit(
                LimitKind.LOAN_PAUSE,
                on,
                f"Loan pause: no new cards from {pause[0].isoformat()} until your {loan} on "
                f"{pause[1].isoformat()}.",
            )
        if on == before:
            break
    return on, list(moved.values())


def _month_status(limits: Sequence[Limit]) -> MonthStatus:
    kinds = {limit.kind for limit in limits}
    for kind, status in (
        (LimitKind.LOAN_PAUSE, MonthStatus.LOAN_PAUSE),
        (LimitKind.YEARLY_LIMIT, MonthStatus.YEARLY_LIMIT),
        (LimitKind.SPACING, MonthStatus.SPACING),
    ):
        if kind in kinds:
            return status
    return MonthStatus.NO_PICK


def _hit_line(hit: RuleHit, bonus: bool) -> str:
    head = f"No sign-up bonus: {hit.rule.name}" if bonus else hit.rule.name
    end = f"Clears on {hit.clears_on.isoformat()}." if hit.clears_on else "No end date."
    return f"{head}: {hit.detail}. {end}"


def _caution_lines(elig: Eligibility) -> tuple[str, ...]:
    return tuple(
        f"{h.rule.name} (unconfirmed): {h.detail or h.rule.explanation}"
        if h.rule.enforced is False
        else f"{h.rule.name}: {h.rule.explanation or h.detail}"
        for h in elig.cautions
    )


def _bonus_lines(
    value: CandidateValue, elig: Eligibility, yearly_spend_cents: int
) -> tuple[list[str], bool]:
    """Bonus reasons and whether the bonus counts."""
    bonus = value.bonus
    if bonus is None:
        return ["No sign-up bonus in our data."], False
    usual = about_usd(spend_in_window(bonus, yearly_spend_cents))
    needs = f"{format_usd(bonus.min_spend_cents)} in {bonus.window_days} days"
    if not bonus_reachable(bonus, yearly_spend_cents):
        return [
            f"Sign-up bonus not counted: it needs {needs}; you usually spend about {usual} "
            "in that time."
        ], False
    if elig.bonus_blocks:
        return [_hit_line(h, bonus=True) for h in elig.bonus_blocks], False
    return [
        f"Sign-up bonus worth about {about_usd(bonus.value_cents)}: {needs} fits your usual "
        f"spending (about {usual} in that time)."
    ], True


def signed_usd(cents: Decimal) -> str:
    return f"-{about_usd(-cents)}" if cents < 0 else about_usd(cents)


@dataclass(frozen=True, slots=True)
class _Run:
    """What stays the same for the whole plan."""

    candidates: tuple[Candidate, ...]
    rules: tuple[IssuerRule, ...]
    settings: PlannerSettings
    pause: tuple[date, date] | None
    horizon_end: date
    yearly_spend_cents: int

    def limits(self, history: History, start: date) -> tuple[date, list[Limit]]:
        return _limits(history, self.settings, self.pause, start)


def _why(
    run: _Run, candidate: Candidate, value: CandidateValue, elig: Eligibility, limits: list[Limit]
) -> list[str]:
    lines = [f"Adds about {about_usd(value.marginal_rewards_cents)} a year in rewards."]
    lines += [f"{h}." for h in value.highlights]
    if value.annual_fee_cents == 0 and value.first_year_fee_cents == 0:
        lines.append("No annual fee.")
    elif value.first_year_fee_cents != value.annual_fee_cents:
        lines.append(
            f"Annual fee {format_usd(value.annual_fee_cents)} "
            f"(first year {format_usd(value.first_year_fee_cents)})."
        )
    else:
        lines.append(f"Annual fee {format_usd(value.annual_fee_cents)}.")
    if value.benefits_cents:
        lines.append(f"Credits and awards worth about {about_usd(value.benefits_cents)} a year.")
    bonus_lines, with_bonus = _bonus_lines(value, elig, run.yearly_spend_cents)
    lines += bonus_lines
    lines.append(
        f"First-year value about {signed_usd(planner_value(value, with_bonus))} after fees."
    )
    checked = [r.name for r in run.rules if applies_to(r, candidate.product) and r.enforced]
    if checked:
        lines.append(f"Passes {', '.join(checked)}.")
    moved = [limit.text for limit in limits if limit.until == elig.on]
    if moved:
        lines.append(f"Apply on or after {elig.on.isoformat()}. {moved[0]}")
    elif limits or elig.on.day != 1:
        lines.append(f"Apply on or after {elig.on.isoformat()}.")
    return lines


@dataclass(frozen=True, slots=True)
class _Option:
    candidate: Candidate
    elig: Eligibility
    value: CandidateValue
    total: Decimal
    with_bonus: bool


def _bonus_wait(
    run: _Run,
    c: Candidate,
    value: CandidateValue,
    history: History,
    *,
    elig: Eligibility,
    end: date,
) -> Eligibility | None:
    """When the bonus is reachable and will be paid again within the horizon, wait for it:
    the evaluation on that date if it's this month, else None (a later month)."""
    bonus, paid_again = value.bonus, elig.bonus_clears_on
    if not (
        bonus is not None
        and bonus_reachable(bonus, run.yearly_spend_cents)
        and elig.bonus_blocks
        and paid_again is not None
        and paid_again <= run.horizon_end
    ):
        return elig
    if paid_again > end:
        return None
    later = earliest_allowed(c.product, history, run.rules, paid_again, end)
    return later if later.status is Status.ALLOWED and later.on <= end else None


def _option(
    run: _Run, c: Candidate, value: CandidateValue, history: History, *, start: date, end: date
) -> _Option | None:
    """`c` as this month's pick, or None when it can't or shouldn't be."""
    if not score_ok(run.settings, c):
        return None
    first = earliest_allowed(c.product, history, run.rules, start, end)
    if first.status is Status.BLOCKED or first.on > end:
        return None
    elig = _bonus_wait(run, c, value, history, elig=first, end=end)
    # A rule's clear date may land in a paused or spaced-out stretch.
    if elig is None or run.limits(history, elig.on)[0] != elig.on:
        return None
    bonus = value.bonus
    with_bonus = (
        bonus is not None
        and bonus_reachable(bonus, run.yearly_spend_cents)
        and not elig.bonus_blocks
    )
    total = planner_value(value, with_bonus)
    return _Option(c, elig, value, total, with_bonus) if total > 0 else None


def _pick(run: _Run, best: _Option, limits: list[Limit]) -> Pick:
    product, value = best.candidate.product, best.value
    return Pick(
        slug=product.slug or "",
        name=product.name,
        issuer=product.issuer,
        apply_on=best.elig.on,
        value_cents=best.total,
        marginal_rewards_cents=value.marginal_rewards_cents,
        annual_fee_cents=value.annual_fee_cents,
        first_year_fee_cents=value.first_year_fee_cents,
        benefits_cents=value.benefits_cents,
        bonus_cents=(
            value.bonus.value_cents if best.with_bonus and value.bonus is not None else Decimal(0)
        ),
        bonus_reachable=(
            None if value.bonus is None else bonus_reachable(value.bonus, run.yearly_spend_cents)
        ),
        why=tuple(_why(run, best.candidate, value, best.elig, limits)),
        cautions=_caution_lines(best.elig),
    )


def _statuses(
    run: _Run, history: History, on: date, pick: Pick | None
) -> tuple[CandidateMonth, ...]:
    out: list[CandidateMonth] = []
    for c in run.candidates:
        slug = c.product.slug or ""
        when = pick.apply_on if pick is not None and pick.slug == slug else on
        elig = evaluate(c.product, history, run.rules, when)
        hits = elig.blocks or elig.bonus_blocks
        clears = elig.clears_on if elig.blocks else elig.bonus_clears_on
        out.append(CandidateMonth(slug, elig.status, clears, tuple(h.rule.slug for h in hits)))
    return tuple(out)


def _month(
    run: _Run,
    history: History,
    m_start: date,
    *,
    first_day: date,
    valuer: Valuer,
    planned: Mapping[str, date],
) -> MonthPlan:
    m_end = add_months(m_start, 1) - DAY
    opens_on, limits = run.limits(history, first_day)
    notes = [limit.text for limit in limits]
    pick: Pick | None = None
    if opens_on <= m_end:
        current = valuer(tuple(planned))
        options = [
            o
            for c in run.candidates
            if c.product.slug not in planned
            and (v := current.get(c.product.slug or "")) is not None
            and (o := _option(run, c, v, history, start=opens_on, end=m_end)) is not None
        ]
        if options:
            best = min(options, key=lambda o: (-o.total, o.candidate.product.slug or ""))
            pick = _pick(run, best, limits)
    if pick is not None:
        status = MonthStatus.PICK
    elif opens_on > m_end:
        status = _month_status(limits)
    else:
        status = MonthStatus.NO_PICK
        if not notes:
            notes.append(NOTHING_THIS_MONTH)
    statuses = _statuses(run, history, first_day, pick)
    return MonthPlan(m_start, status, opens_on, pick, tuple(notes), statuses)


NOTHING_THIS_MONTH = "No card is allowed and worth applying for this month."


def plan(
    *,
    candidates: Sequence[Candidate],
    valuer: Valuer,
    history: History,
    rules: Sequence[IssuerRule],
    settings: PlannerSettings,
    as_of: date,
    months: int,
    yearly_spend_cents: int,
) -> Plan:
    """The member's schedule (see the module docstring)."""
    if months < 1:
        raise ValueError("months must be at least 1")
    first_month = as_of.replace(day=1)
    run = _Run(
        candidates=tuple(
            sorted((c for c in candidates if c.product.slug), key=lambda c: c.product.slug or "")
        ),
        rules=tuple(rules),
        settings=settings,
        pause=pause_window(settings, as_of),
        horizon_end=add_months(first_month, months) - DAY,
        yearly_spend_cents=yearly_spend_cents,
    )
    by_slug = {c.product.slug: c.product for c in run.candidates}
    start_history = history
    # Picks so far, in order (the valuer's key).
    planned_on: dict[str, date] = {}
    month_plans: list[MonthPlan] = []
    for i in range(months):
        m_start = add_months(first_month, i)
        month = _month(
            run,
            history,
            m_start,
            first_day=max(m_start, as_of),
            valuer=valuer,
            planned=planned_on,
        )
        month_plans.append(month)
        if month.pick is not None:
            history = history.with_pick(by_slug[month.pick.slug], month.pick.apply_on)
            planned_on[month.pick.slug] = month.pick.apply_on

    notes: list[str] = []
    if run.pause is not None:
        notes.append(
            f"New cards pause from {run.pause[0].isoformat()} until your "
            f"{settings.loan_type or 'loan'} on {run.pause[1].isoformat()}."
        )
    if yearly_spend_cents <= 0:
        notes.append("Log some spending first: values and bonuses use your spending.")
    return Plan(
        as_of=as_of,
        months=tuple(month_plans),
        candidates=_summaries(
            run, valuer(()), start_history, as_of=as_of, planned_on=planned_on, first=month_plans[0]
        ),
        pause=run.pause,
        yearly_spend_cents=yearly_spend_cents,
        notes=tuple(notes),
    )


def _why_not(
    run: _Run,
    c: Candidate,
    elig: Eligibility,
    value: CandidateValue | None,
    first: MonthPlan,
) -> list[str]:
    lines: list[str] = []
    if first.status is not MonthStatus.PICK:
        lines += [n for n in first.notes if n != NOTHING_THIS_MONTH]
    lines += [_hit_line(h, bonus=False) for h in elig.blocks]
    if not score_ok(run.settings, c):
        lines.append(
            f"Usually needs a credit score of {c.min_score_range} or higher; yours is "
            f"{run.settings.score_range}."
        )
    if value is not None:
        bonus_lines, with_bonus = _bonus_lines(value, elig, run.yearly_spend_cents)
        if value.bonus is not None and not with_bonus:
            lines += bonus_lines
        total = planner_value(value, with_bonus)
        if total <= 0:
            lines.append(
                f"Doesn't add value: about {signed_usd(total)} in the first year after fees."
            )
    return lines


def _summaries(
    run: _Run,
    values: Mapping[str, CandidateValue],
    history: History,
    *,
    as_of: date,
    planned_on: Mapping[str, date],
    first: MonthPlan,
) -> tuple[CandidateSummary, ...]:
    first_pick = first.pick.slug if first.pick else None
    out: list[CandidateSummary] = []
    for c in run.candidates:
        slug = c.product.slug or ""
        elig = evaluate(c.product, history, run.rules, as_of)
        value = values.get(slug)
        total = Decimal(0)
        reachable: bool | None = None
        if value is not None:
            total = planner_value(value, _bonus_lines(value, elig, run.yearly_spend_cents)[1])
            if value.bonus is not None:
                reachable = bonus_reachable(value.bonus, run.yearly_spend_cents)
        why_not: list[str] = []
        if slug != first_pick:
            why_not = _why_not(run, c, elig, value, first)
            if slug in planned_on:
                why_not.append(f"Planned for {month_label(planned_on[slug])}.")
            elif not why_not:
                why_not.append("Other cards are worth more; it isn't in this plan.")
        out.append(
            CandidateSummary(
                slug=slug,
                name=c.product.name,
                issuer=c.product.issuer,
                status=elig.status,
                clears_on=elig.clears_on,
                bonus_clears_on=elig.bonus_clears_on,
                value_cents=total,
                bonus_reachable=reachable,
                planned_on=planned_on.get(slug),
                why_not_now=tuple(why_not),
                cautions=_caution_lines(elig),
                blocks=elig.blocks,
                bonus_blocks=elig.bonus_blocks,
            )
        )
    return tuple(out)
