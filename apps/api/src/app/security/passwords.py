"""Password hashing (argon2id) and password policy.

Hashing uses argon2-cffi with the RFC 9106 "low memory" profile (argon2id,
t=3, m=64 MiB, p=4), which is the library's recommended default.

Policy: at least MIN_PASSWORD_LENGTH characters, at most MAX_PASSWORD_LENGTH, and
not on the bundled common-password list (SecLists 10k-most-common, MIT; see
THIRD_PARTY_NOTICES.md).
"""

from __future__ import annotations

import unicodedata
from enum import StrEnum
from functools import lru_cache
from importlib import resources

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from argon2.profiles import RFC_9106_LOW_MEMORY

MIN_PASSWORD_LENGTH = 12
# Upper bound so a huge password can't be used to burn CPU/memory.
MAX_PASSWORD_LENGTH = 256

_hasher = PasswordHasher.from_parameters(RFC_9106_LOW_MEMORY)


class PasswordProblem(StrEnum):
    TOO_SHORT = "too_short"
    TOO_LONG = "too_long"
    TOO_COMMON = "too_common"


def _normalize(password: str) -> str:
    # NFKC so visually identical Unicode input hashes the same way.
    return unicodedata.normalize("NFKC", password)


@lru_cache(maxsize=1)
def _common_passwords() -> frozenset[str]:
    text = (
        resources.files("app.security")
        .joinpath("data/common-passwords.txt")
        .read_text(encoding="utf-8")
    )
    return frozenset(line.strip().lower() for line in text.splitlines() if line.strip())


def check_password_policy(password: str) -> list[PasswordProblem]:
    """Return a list of policy problems (empty list = acceptable)."""
    pw = _normalize(password)
    problems: list[PasswordProblem] = []
    if len(pw) < MIN_PASSWORD_LENGTH:
        problems.append(PasswordProblem.TOO_SHORT)
    if len(pw) > MAX_PASSWORD_LENGTH:
        problems.append(PasswordProblem.TOO_LONG)
    if pw.lower() in _common_passwords():
        problems.append(PasswordProblem.TOO_COMMON)
    return problems


def hash_password(password: str) -> str:
    return _hasher.hash(_normalize(password))


def verify_password(stored_hash: str, password: str) -> bool:
    """True if `password` matches. Never raises on a mismatch or malformed hash."""
    try:
        return _hasher.verify(stored_hash, _normalize(password))
    except VerifyMismatchError, VerificationError, InvalidHashError:
        return False


def needs_rehash(stored_hash: str) -> bool:
    """True if the hash was made with older parameters and should be upgraded on login."""
    return _hasher.check_needs_rehash(stored_hash)


# A fixed dummy hash, verified against when an account doesn't exist so that
# "unknown email" and "wrong password" take similar time (enumeration resistance).
_DUMMY_HASH = _hasher.hash("rp-dummy-password-for-timing-equalization")


def burn_verify_time(password: str) -> None:
    verify_password(_DUMMY_HASH, password)
