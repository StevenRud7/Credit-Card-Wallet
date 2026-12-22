"""ARQ worker configuration.

Run in dev:  arq app.workers.settings.WorkerSettings --watch src
"""

from __future__ import annotations

from typing import Any, ClassVar

from arq import cron
from arq.connections import RedisSettings

from app.config import get_settings
from app.db.engine import make_engine, make_sessionmaker
from app.logging_config import configure_logging
from app.workers.jobs import (
    annual_fee_upcoming,
    credit_reset_reminders,
    heartbeat,
    materialize_recurring_expenses,
    rotating_activation_reminders,
    signup_bonus_deadline_reminders,
)

_settings = get_settings()


async def on_startup(ctx: dict[str, Any]) -> None:
    configure_logging(_settings)
    ctx["engine"] = make_engine(_settings.database_url)
    ctx["sessionmaker"] = make_sessionmaker(ctx["engine"])


async def on_shutdown(ctx: dict[str, Any]) -> None:
    await ctx["engine"].dispose()


class WorkerSettings:
    redis_settings = RedisSettings.from_dsn(_settings.redis_url)
    on_startup = on_startup
    on_shutdown = on_shutdown
    functions: ClassVar[list[Any]] = [
        heartbeat,
        materialize_recurring_expenses,
        signup_bonus_deadline_reminders,
        credit_reset_reminders,
        annual_fee_upcoming,
        rotating_activation_reminders,
    ]
    cron_jobs: ClassVar[list[Any]] = [
        # Every 5 minutes. `unique=True` stops overlapping runs across worker processes.
        cron(heartbeat, minute={0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55}, unique=True),
        # Hourly, so bills post soon after midnight in every time zone (the job is idempotent).
        cron(materialize_recurring_expenses, minute={7}, unique=True, run_at_startup=True),
        # Reminders: daily at 14:00 UTC (morning in the US). Each user's "today" is their own
        # time zone's, and a missed day is caught up on the next run (see domain/reminders).
        cron(signup_bonus_deadline_reminders, hour={14}, minute={0}, unique=True),
        cron(credit_reset_reminders, hour={14}, minute={5}, unique=True),
        cron(annual_fee_upcoming, hour={14}, minute={10}, unique=True),
        cron(rotating_activation_reminders, hour={14}, minute={15}, unique=True),
    ]
    # Never keep job results containing anything sensitive for long.
    keep_result = 60
