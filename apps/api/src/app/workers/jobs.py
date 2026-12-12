"""Background jobs.

Rules for every job (PROJECT_BRIEF.md Section 14): idempotent, logged WITHOUT personal
data, covered by tests.
"""

from __future__ import annotations

import logging
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.services.recurring import materialize_due

logger = logging.getLogger(__name__)


async def heartbeat(ctx: dict[str, Any]) -> str:
    """No-op scheduled job proving the scheduler runs. Safe to run any number of times."""
    logger.info("worker heartbeat (job_try=%s)", ctx.get("job_try"))
    return "ok"


async def materialize_recurring_expenses(ctx: dict[str, Any]) -> dict[str, int]:
    """Log every recurring charge that has come due (in each user's time zone).

    Idempotent: a period is logged at most once (unique index + ON CONFLICT DO NOTHING),
    so running it hourly, twice, or after downtime is safe; missed days are caught up.
    """
    sessionmaker: async_sessionmaker[AsyncSession] = ctx["sessionmaker"]
    async with sessionmaker() as session:
        return await materialize_due(session)
