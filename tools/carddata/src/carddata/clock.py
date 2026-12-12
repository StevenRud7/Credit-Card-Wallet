"""One place for "today" (local calendar date of the machine running the tool)."""

from __future__ import annotations

from datetime import date, datetime


def today() -> date:
    return datetime.now().astimezone().date()
