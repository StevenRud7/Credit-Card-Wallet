"""Fixed-window rate limits for auth endpoints (Redis-backed; PROJECT_BRIEF.md 10.1).

Keys hold only a SHA-256 of the identifier (client address or email blind index) and
expire with their window, so no personal data is stored in Redis.
"""

from __future__ import annotations

import hashlib
import time
from dataclasses import dataclass, field
from typing import Protocol

from redis.asyncio import Redis


@dataclass(frozen=True, slots=True)
class Limit:
    scope: str
    max_hits: int
    window_seconds: int


# Per client address and, where an email is involved, per account.
REGISTER_PER_CLIENT = Limit("register:client", 5, 3600)
LOGIN_PER_CLIENT = Limit("login:client", 20, 900)
LOGIN_PER_ACCOUNT = Limit("login:account", 8, 900)
RESET_PER_CLIENT = Limit("reset:client", 10, 3600)
RESET_PER_ACCOUNT = Limit("reset:account", 3, 3600)
VERIFY_PER_CLIENT = Limit("verify:client", 20, 3600)
# Two-factor codes: per client, per pending sign-in, and per account (any 2FA check).
MFA_PER_CLIENT = Limit("mfa:client", 20, 900)
MFA_PER_CHALLENGE = Limit("mfa:challenge", 5, 300)
MFA_PER_ACCOUNT = Limit("mfa:account", 10, 900)
# Community reports, per signed-in user.
MERCHANT_REPORT_PER_USER = Limit("report:merchant:user", 20, 3600)
DATA_REPORT_PER_USER = Limit("report:data:user", 10, 3600)


@dataclass(frozen=True, slots=True)
class LimitResult:
    allowed: bool
    retry_after_seconds: int


class RateLimiter(Protocol):
    async def hit(self, limit: Limit, identifier: bytes | str) -> LimitResult: ...


def _key(limit: Limit, identifier: bytes | str) -> str:
    raw = identifier.encode() if isinstance(identifier, str) else identifier
    return f"rl:{limit.scope}:{hashlib.sha256(raw).hexdigest()}"


class RedisRateLimiter:
    def __init__(self, redis: Redis) -> None:
        self.redis = redis

    async def hit(self, limit: Limit, identifier: bytes | str) -> LimitResult:
        key = _key(limit, identifier)
        async with self.redis.pipeline(transaction=True) as pipe:
            pipe.incr(key)
            pipe.expire(key, limit.window_seconds, nx=True)
            pipe.ttl(key)
            count, _, ttl = await pipe.execute()
        allowed = int(count) <= limit.max_hits
        return LimitResult(allowed, 0 if allowed else max(int(ttl), 1))


@dataclass
class MemoryRateLimiter:
    """In-process limiter for tests (same fixed-window semantics)."""

    windows: dict[str, tuple[float, int]] = field(default_factory=dict)

    async def hit(self, limit: Limit, identifier: bytes | str) -> LimitResult:
        key = _key(limit, identifier)
        now = time.monotonic()
        start, count = self.windows.get(key, (now, 0))
        if now - start >= limit.window_seconds:
            start, count = now, 0
        count += 1
        self.windows[key] = (start, count)
        if count <= limit.max_hits:
            return LimitResult(True, 0)
        return LimitResult(False, max(int(limit.window_seconds - (now - start)), 1))
