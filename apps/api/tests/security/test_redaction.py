import logging

import pytest

from app.logging_config import JsonRedactingFormatter, RedactingFormatter
from app.security.redaction import (
    EMAIL_REDACTED,
    NUMBER_REDACTED,
    contains_sensitive_number,
    redact,
)


@pytest.mark.parametrize(
    "text",
    [
        "user jane.doe+tag@example.co.uk signed in",
        "contact: A_B@sub.domain.io",
    ],
)
def test_redacts_emails(text: str) -> None:
    out = redact(text)
    assert "@" not in out
    assert EMAIL_REDACTED in out


@pytest.mark.parametrize(
    "number",
    [
        "411111111111",  # 12 digits
        "4111111111111111",  # 16 digits
        "4111111111111111111",  # 19 digits
        "4111 1111 1111 1111",
        "4111-1111-1111-1111",
        "3782 822463 10005",  # Amex grouping
    ],
)
def test_redacts_card_like_numbers(number: str) -> None:
    out = redact(f"charged card {number} today")
    assert NUMBER_REDACTED in out
    assert number not in out
    assert contains_sensitive_number(number)


@pytest.mark.parametrize(
    "text",
    [
        "amount 12345 cents",
        "date 2026-12-11",
        "12345678901",  # 11 digits: below threshold
        "order 123 456 789",  # 9 digits in groups
    ],
)
def test_leaves_short_numbers(text: str) -> None:
    assert redact(text) == text
    assert not contains_sensitive_number(text)


def test_twenty_digit_run_is_not_partially_matched() -> None:
    # 20+ digit runs aren't card numbers; lookarounds prevent matching a 19-digit slice.
    assert redact("x" + "1" * 25 + "x") == "x" + "1" * 25 + "x"


def _record(msg: str, *args: object, exc: bool = False) -> logging.LogRecord:
    exc_info = None
    if exc:
        try:
            raise ValueError("boom for someone@example.com")
        except ValueError:
            import sys

            exc_info = sys.exc_info()
    return logging.LogRecord("t", logging.INFO, __file__, 1, msg, args, exc_info)


@pytest.mark.parametrize("formatter", [RedactingFormatter("%(message)s"), JsonRedactingFormatter()])
def test_formatters_redact_args_and_tracebacks(formatter: logging.Formatter) -> None:
    out = formatter.format(_record("login %s card %s", "a@b.com", "4111111111111111", exc=True))
    assert "a@b.com" not in out
    assert "4111111111111111" not in out
    assert "someone@example.com" not in out
    assert EMAIL_REDACTED in out
    assert NUMBER_REDACTED in out
