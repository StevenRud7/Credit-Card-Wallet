"""Redaction of sensitive values from free text (logs, error reports).

Two patterns are scrubbed everywhere:
- anything shaped like an email address
- digit runs of 12-19 digits (possible card/account numbers), including runs
  broken up by single spaces or dashes ("4111 1111 1111 1111", "4111-1111-...")
"""

from __future__ import annotations

import re

EMAIL_REDACTED = "[REDACTED_EMAIL]"
NUMBER_REDACTED = "[REDACTED_NUMBER]"

_EMAIL_RE = re.compile(
    r"[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?"
    r"(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+"
)
# A digit, then 11-18 more digits each optionally preceded by one space or dash.
# Lookarounds stop us from matching the middle of a longer digit run.
_NUMBER_RE = re.compile(r"(?<!\d)\d(?:[ -]?\d){11,18}(?!\d)")


def redact(text: str) -> str:
    """Return `text` with email addresses and long digit runs replaced."""
    text = _EMAIL_RE.sub(EMAIL_REDACTED, text)
    return _NUMBER_RE.sub(NUMBER_REDACTED, text)


def contains_sensitive_number(text: str) -> bool:
    """True if `text` contains a 12-19 digit run (possible card or account number)."""
    return _NUMBER_RE.search(text) is not None
