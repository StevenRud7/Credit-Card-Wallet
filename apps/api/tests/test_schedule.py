from datetime import date

from app.models.enums import RecurringFrequency as F
from app.services.schedule import first_on_or_after, next_occurrence, occurrences


def test_monthly_keeps_the_day_and_clamps_short_months() -> None:
    assert next_occurrence(date(2026, 1, 31), F.MONTHLY, 31) == date(2026, 2, 28)
    assert next_occurrence(date(2026, 2, 28), F.MONTHLY, 31) == date(2026, 3, 31)
    assert next_occurrence(date(2028, 1, 31), F.MONTHLY, 31) == date(2028, 2, 29)  # leap year
    assert next_occurrence(date(2026, 12, 15), F.MONTHLY, 15) == date(2027, 1, 15)


def test_other_frequencies() -> None:
    assert next_occurrence(date(2026, 1, 1), F.WEEKLY, None) == date(2026, 1, 8)
    assert next_occurrence(date(2026, 1, 1), F.BIWEEKLY, None) == date(2026, 1, 15)
    assert next_occurrence(date(2026, 11, 30), F.QUARTERLY, 30) == date(2027, 2, 28)
    assert next_occurrence(date(2024, 2, 29), F.ANNUALLY, 29) == date(2025, 2, 28)


def test_occurrences_and_first_on_or_after() -> None:
    dates = occurrences(date(2026, 10, 31), F.MONTHLY, 31, date(2026, 12, 31))
    assert dates == [date(2026, 10, 31), date(2026, 11, 30), date(2026, 12, 31)]
    assert occurrences(date(2027, 1, 1), F.MONTHLY, 1, date(2026, 12, 31)) == []
    assert first_on_or_after(date(2026, 1, 5), F.MONTHLY, 5, date(2026, 12, 12)) == date(2027, 1, 5)
    assert first_on_or_after(date(2026, 12, 20), F.WEEKLY, None, date(2026, 12, 12)) == date(
        2026, 12, 20
    )
