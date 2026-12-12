"""Recurring-bill schedule math (pure: no database, no clock)."""

from __future__ import annotations

import calendar
from datetime import date, timedelta

from app.models.enums import RecurringFrequency

MONTHS = {
    RecurringFrequency.MONTHLY: 1,
    RecurringFrequency.QUARTERLY: 3,
    RecurringFrequency.ANNUALLY: 12,
}
DAYS = {RecurringFrequency.WEEKLY: 7, RecurringFrequency.BIWEEKLY: 14}
PER_YEAR = {
    RecurringFrequency.WEEKLY: 52,
    RecurringFrequency.BIWEEKLY: 26,
    RecurringFrequency.MONTHLY: 12,
    RecurringFrequency.QUARTERLY: 4,
    RecurringFrequency.ANNUALLY: 1,
}


def _add_months(on: date, months: int, day_of_month: int) -> date:
    month_index = on.month - 1 + months
    year, month = on.year + month_index // 12, month_index % 12 + 1
    # A bill on the 31st falls on the last day of shorter months.
    day = min(day_of_month, calendar.monthrange(year, month)[1])
    return date(year, month, day)


def next_occurrence(after: date, frequency: RecurringFrequency, day_of_month: int | None) -> date:
    """The charge date after `after` (which is itself a charge date)."""
    if frequency in DAYS:
        return after + timedelta(days=DAYS[frequency])
    return _add_months(after, MONTHS[frequency], day_of_month or after.day)


def occurrences(
    start: date,
    frequency: RecurringFrequency,
    day_of_month: int | None,
    until: date,
    limit: int = 400,
) -> list[date]:
    """Charge dates from `start` (inclusive) through `until` (inclusive)."""
    out: list[date] = []
    current = start
    while current <= until and len(out) < limit:
        out.append(current)
        current = next_occurrence(current, frequency, day_of_month)
    return out


def first_on_or_after(
    start: date, frequency: RecurringFrequency, day_of_month: int | None, on: date
) -> date:
    """The first charge date on or after `on` in the schedule that begins at `start`."""
    current = start
    for _ in range(10_000):
        if current >= on:
            return current
        current = next_occurrence(current, frequency, day_of_month)
    return current
