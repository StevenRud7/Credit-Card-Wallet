"""Background jobs.

Rules for every job (PROJECT_BRIEF.md Section 14): idempotent, logged WITHOUT personal
data, covered by tests.
"""

from __future__ import annotations

import logging
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.domain.reminders import ReminderKind
from app.services.recurring import materialize_due
from app.services.reminders import create_due_notices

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


async def _reminders(ctx: dict[str, Any], kind: ReminderKind) -> dict[str, int]:
    sessionmaker: async_sessionmaker[AsyncSession] = ctx["sessionmaker"]
    async with sessionmaker() as session:
        return await create_due_notices(session, kind)


# The four reminder jobs (PROJECT_BRIEF.md 14). Each turns the reminders of its kind that
# are due today (in each user's time zone) into in-app notices. Idempotent: a reminder
# step's dedupe key is unique per user, so re-runs and catch-up runs create nothing twice.


async def signup_bonus_deadline_reminders(ctx: dict[str, Any]) -> dict[str, int]:
    return await _reminders(ctx, ReminderKind.SIGNUP_BONUS_DEADLINE)


async def credit_reset_reminders(ctx: dict[str, Any]) -> dict[str, int]:
    return await _reminders(ctx, ReminderKind.CREDIT_RESET)


async def annual_fee_upcoming(ctx: dict[str, Any]) -> dict[str, int]:
    return await _reminders(ctx, ReminderKind.ANNUAL_FEE_UPCOMING)


async def rotating_activation_reminders(ctx: dict[str, Any]) -> dict[str, int]:
    return await _reminders(ctx, ReminderKind.ROTATING_ACTIVATION)
