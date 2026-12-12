from __future__ import annotations

import asyncio
import os
import uuid

import pytest
from redis.asyncio import Redis
from starlette.requests import HTTPConnection

from app.auth.csrf import CSRF_COOKIE, csrf_ok
from app.services.accounts import summarize_user_agent
from app.services.rate_limit import Limit, MemoryRateLimiter, RedisRateLimiter

REDIS_URL = os.environ.get("TEST_REDIS_URL", "redis://127.0.0.1:6379/15")


def _conn(headers: dict[str, str]) -> HTTPConnection:
    raw = [(k.lower().encode(), v.encode()) for k, v in headers.items()]
    return HTTPConnection({"type": "http", "headers": raw})


def test_csrf_rules() -> None:
    cookie = f"rp_session=abc; {CSRF_COOKIE}=tok123"
    assert csrf_ok(_conn({"cookie": cookie}), "GET")
    assert not csrf_ok(_conn({"cookie": cookie}), "POST")
    assert not csrf_ok(_conn({"cookie": cookie, "x-csrf-token": "wrong"}), "DELETE")
    assert csrf_ok(_conn({"cookie": cookie, "x-csrf-token": "tok123"}), "PATCH")
    # Bearer (mobile) and unauthenticated requests are not cookie-driven.
    assert csrf_ok(_conn({"authorization": "Bearer xyz"}), "POST")
    assert csrf_ok(_conn({}), "POST")
    # A session cookie without the CSRF cookie can never pass.
    assert not csrf_ok(_conn({"cookie": "rp_session=abc", "x-csrf-token": ""}), "POST")


def test_user_agent_summary_is_coarse() -> None:
    ua = (
        "Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 "
        "(KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1"
    )
    assert summarize_user_agent(ua) == "Safari on iOS"
    assert summarize_user_agent(None) is None


async def test_memory_limiter_blocks_after_max_hits() -> None:
    limiter = MemoryRateLimiter()
    limit = Limit("t", 2, 60)
    results = [await limiter.hit(limit, "client") for _ in range(3)]
    assert [r.allowed for r in results] == [True, True, False]
    assert results[2].retry_after_seconds > 0
    assert (await limiter.hit(limit, "other-client")).allowed


async def _redis_or_skip() -> Redis:
    redis: Redis = Redis.from_url(REDIS_URL)
    try:
        async with asyncio.timeout(2):
            await redis.ping()
    except Exception:
        await redis.aclose()
        if os.environ.get("REQUIRE_DB") == "1":
            pytest.fail(f"Redis not reachable: {REDIS_URL}")
        pytest.skip("Redis not reachable (run `pnpm db:up`)")
    return redis


async def test_redis_limiter_counts_and_expires() -> None:
    redis = await _redis_or_skip()
    try:
        limiter = RedisRateLimiter(redis)
        limit = Limit(f"test-{uuid.uuid4().hex}", 2, 30)
        results = [await limiter.hit(limit, "client") for _ in range(3)]
        assert [r.allowed for r in results] == [True, True, False]
        assert 0 < results[2].retry_after_seconds <= 30
        # Keys hold only a hash of the identifier.
        keys = [k.decode() async for k in redis.scan_iter(f"rl:{limit.scope}:*")]
        assert keys
        assert all("client" not in k for k in keys)
        for k in keys:
            await redis.delete(k)
    finally:
        await redis.aclose()
