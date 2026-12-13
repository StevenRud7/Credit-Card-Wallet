"""Redaction of sensitive values from free text (logs, error reports).

These patterns are scrubbed everywhere:
- anything shaped like an email address
- digit runs of 12-19 digits (possible card/account numbers), including runs
  broken up by single spaces or dashes ("4111 1111 1111 1111", "4111-1111-...")
- two-factor material: `otpauth://` URIs, base32 TOTP secrets (32 characters) and
  recovery codes (xxxx-xxxx-xxxx-xxxx)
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

SECRET_REDACTED = "[REDACTED_SECRET]"  # noqa: S105 - a placeholder label, not a secret
_OTPAUTH_RE = re.compile(r"otpauth://\S+", re.IGNORECASE)
# A 160-bit TOTP secret in base32 is exactly 32 characters from A-Z2-7.
_TOTP_SECRET_RE = re.compile(r"(?<![A-Za-z0-9])[A-Z2-7]{32}(?![A-Za-z0-9])")
_RECOVERY_CODE_RE = re.compile(
    r"(?<![A-Za-z0-9])[a-z2-7]{4}-[a-z2-7]{4}-[a-z2-7]{4}-[a-z2-7]{4}(?![A-Za-z0-9])",
    re.IGNORECASE,
)


def redact(text: str) -> str:
    """Return `text` with emails, long digit runs and two-factor secrets replaced."""
    text = _OTPAUTH_RE.sub(SECRET_REDACTED, text)
    text = _TOTP_SECRET_RE.sub(SECRET_REDACTED, text)
    text = _RECOVERY_CODE_RE.sub(SECRET_REDACTED, text)
    text = _EMAIL_RE.sub(EMAIL_REDACTED, text)
    return _NUMBER_RE.sub(NUMBER_REDACTED, text)


def contains_sensitive_number(text: str) -> bool:
    """True if `text` contains a 12-19 digit run (possible card or account number)."""
    return _NUMBER_RE.search(text) is not None
