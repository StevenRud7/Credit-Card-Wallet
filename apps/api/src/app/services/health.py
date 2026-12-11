"""Dependency health checks (database, redis) with short timeouts."""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Awaitable, Callable

from redis.asyncio import Redis
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

logger = logging.getLogger(__name__)

CHECK_TIMEOUT_SECONDS = 2.0

Check = Callable[[], Awaitable[None]]


class HealthChecker:
    def __init__(self, checks: dict[str, Check]) -> None:
        self.checks = checks

    async def run(self) -> dict[str, bool]:
        async def one(name: str, check: Check) -> tuple[str, bool]:
            try:
                async with asyncio.timeout(CHECK_TIMEOUT_SECONDS):
                    await check()
            except Exception as exc:  # any failure means "not healthy"
                logger.warning("health check %s failed: %s", name, type(exc).__name__)
                return name, False
            return name, True

        results = await asyncio.gather(*(one(n, c) for n, c in self.checks.items()))
        return dict(results)


def database_check(engine: AsyncEngine) -> Check:
    async def check() -> None:
        async with engine.connect() as conn:
            await conn.execute(text("SELECT 1"))

    return check


def redis_check(redis: Redis) -> Check:
    async def check() -> None:
        await redis.ping()

    return check
