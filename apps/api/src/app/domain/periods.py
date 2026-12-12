"""Cap period arithmetic (month, quarter, calendar year, cardmember year, lifetime)."""

from __future__ import annotations

import calendar
from datetime import date

from app.domain.types import CapPeriod


def quarter_of(on: date) -> int:
    return (on.month - 1) // 3 + 1


def add_months(on: date, months: int) -> date:
    """`on` plus whole months, clamped to the month's last day (Jan 31 + 1 = Feb 28/29)."""
    index = on.month - 1 + months
    year, month = on.year + index // 12, index % 12 + 1
    return date(year, month, min(on.day, calendar.monthrange(year, month)[1]))


def anniversary(opened_on: date, year: int) -> date:
    """The open date's anniversary in `year` (Feb 29 opens -> Feb 28 in other years)."""
    try:
        return opened_on.replace(year=year)
    except ValueError:
        return date(year, 2, 28)


def period_start(period: CapPeriod, on: date, opened_on: date) -> date:
    """First day of the cap period containing `on`."""
    match period:
        case CapPeriod.MONTH:
            return on.replace(day=1)
        case CapPeriod.QUARTER:
            return date(on.year, (quarter_of(on) - 1) * 3 + 1, 1)
        case CapPeriod.CALENDAR_YEAR:
            return date(on.year, 1, 1)
        case CapPeriod.LIFETIME:
            return date.min
        case CapPeriod.CARDMEMBER_YEAR:
            this_year = anniversary(opened_on, on.year)
            return this_year if this_year <= on else anniversary(opened_on, on.year - 1)
