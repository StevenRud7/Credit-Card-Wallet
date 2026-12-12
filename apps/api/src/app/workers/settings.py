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
from app.workers.jobs import heartbeat, materialize_recurring_expenses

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
    functions: ClassVar[list[Any]] = [heartbeat, materialize_recurring_expenses]
    cron_jobs: ClassVar[list[Any]] = [
        # Every 5 minutes. `unique=True` stops overlapping runs across worker processes.
        cron(heartbeat, minute={0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55}, unique=True),
        # Hourly, so bills post soon after midnight in every time zone (the job is idempotent).
        cron(materialize_recurring_expenses, minute={7}, unique=True, run_at_startup=True),
    ]
    # Never keep job results containing anything sensitive for long.
    keep_result = 60
