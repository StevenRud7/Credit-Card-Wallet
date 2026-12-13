"""TOTP (RFC 6238) on top of HOTP (RFC 4226), plus recovery codes.

A small, dependency-free implementation, checked against the RFC 6238 Appendix B test
vectors (tests/security/test_totp.py). Parameters match what authenticator apps expect:
HMAC-SHA1, 6 digits, 30-second steps, a 160-bit random secret.

`match_step` accepts the current step and one step either side (clock drift) and returns
the step that matched, so the caller can store it and refuse that code (or any earlier
one) next time: a code is never accepted twice.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
import time
from urllib.parse import quote, urlencode

STEP_SECONDS = 30
DIGITS = 6
SECRET_BYTES = 20  # 160 bits, as RFC 4226 recommends
DRIFT_STEPS = 1

ISSUER = "Rewards Planner"

# Recovery codes: 16 base32 characters = 80 bits, shown as xxxx-xxxx-xxxx-xxxx.
RECOVERY_CODE_COUNT = 10
_RECOVERY_CHARS = 16
_BASE32 = "abcdefghijklmnopqrstuvwxyz234567"


def new_secret() -> bytes:
    return secrets.token_bytes(SECRET_BYTES)


def secret_to_base32(secret: bytes) -> str:
    """The manual-entry key (no padding, as authenticator apps expect)."""
    return base64.b32encode(secret).decode("ascii").rstrip("=")


def hotp(secret: bytes, counter: int, *, digits: int = DIGITS, digest: str = "sha1") -> str:
    """RFC 4226 HOTP value for `counter`."""
    mac = hmac.new(secret, counter.to_bytes(8, "big"), digest).digest()
    offset = mac[-1] & 0x0F
    value = int.from_bytes(mac[offset : offset + 4], "big") & 0x7FFFFFFF
    return str(value % 10**digits).zfill(digits)


def time_step(at: float) -> int:
    return int(at // STEP_SECONDS)


def totp(secret: bytes, at: float, *, digits: int = DIGITS, digest: str = "sha1") -> str:
    """RFC 6238 TOTP value at unix time `at`."""
    return hotp(secret, time_step(at), digits=digits, digest=digest)


def normalize_code(code: str) -> str:
    """Strip the spaces and dashes people type ("123 456")."""
    return "".join(ch for ch in code if not ch.isspace() and ch != "-")


def match_step(
    secret: bytes, code: str, *, at: float | None = None, after_step: int | None = None
) -> int | None:
    """The time step `code` belongs to (now +/- 1 step), or None.

    Steps at or before `after_step` (the last one used) are refused, so a code can't be
    replayed within its window and an older code can't follow a newer one.
    """
    code = normalize_code(code)
    if len(code) != DIGITS or not code.isdigit():
        return None
    now = time_step(time.time() if at is None else at)
    found: int | None = None
    for step in range(now - DRIFT_STEPS, now + DRIFT_STEPS + 1):
        # Check every candidate (constant work), keep the match.
        if hmac.compare_digest(hotp(secret, step), code) and found is None:
            found = step
    if found is None or (after_step is not None and found <= after_step):
        return None
    return found


def provisioning_uri(secret: bytes, account_name: str) -> str:
    """`otpauth://totp/...` URI for QR codes (Key Uri Format used by authenticator apps)."""
    label = quote(f"{ISSUER}:{account_name}", safe=":@")
    query = urlencode(
        {
            "secret": secret_to_base32(secret),
            "issuer": ISSUER,
            "algorithm": "SHA1",
            "digits": DIGITS,
            "period": STEP_SECONDS,
        },
        quote_via=quote,
    )
    return f"otpauth://totp/{label}?{query}"


def new_recovery_codes(count: int = RECOVERY_CODE_COUNT) -> list[str]:
    codes = []
    for _ in range(count):
        raw = "".join(secrets.choice(_BASE32) for _ in range(_RECOVERY_CHARS))
        codes.append("-".join(raw[i : i + 4] for i in range(0, _RECOVERY_CHARS, 4)))
    return codes


def normalize_recovery_code(code: str) -> str:
    return normalize_code(code).lower()


def looks_like_recovery_code(code: str) -> bool:
    cleaned = normalize_recovery_code(code)
    return len(cleaned) == _RECOVERY_CHARS and all(ch in _BASE32 for ch in cleaned)


def hash_recovery_code(code: str) -> bytes:
    """SHA-256 of the normalized code. 80-bit random codes make a plain hash sufficient."""
    return hashlib.sha256(normalize_recovery_code(code).encode("ascii")).digest()
