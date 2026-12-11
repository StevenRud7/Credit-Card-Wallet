"""Blind index for email lookup and uniqueness without storing the plain email.

blind_index = HMAC-SHA256(normalized_email, EMAIL_INDEX_KEY)

Normalization is deliberately minimal (trim + lowercase). Provider-specific rules
(Gmail dots, "+tag" suffixes) are NOT applied; see PROJECT_BRIEF.md Section 10.2.
"""

from __future__ import annotations

import hashlib
import hmac

MIN_INDEX_KEY_BYTES = 32


def normalize_email(email: str) -> str:
    return email.strip().lower()


def email_blind_index(email: str, index_key: bytes) -> bytes:
    if len(index_key) < MIN_INDEX_KEY_BYTES:
        raise ValueError("EMAIL_INDEX_KEY must be at least 32 bytes")
    return hmac.new(index_key, normalize_email(email).encode("utf-8"), hashlib.sha256).digest()
