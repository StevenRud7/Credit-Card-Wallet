"""Background jobs.

Rules for every job (PROJECT_BRIEF.md Section 14): idempotent, logged WITHOUT personal
data, covered by tests. Real jobs (materialize_recurring_expenses, reminders, ...) land
in Phase 1+.
"""

from __future__ import annotations

import logging
from typing import Any

logger = logging.getLogger(__name__)


async def heartbeat(ctx: dict[str, Any]) -> str:
    """No-op scheduled job proving the scheduler runs. Safe to run any number of times."""
    logger.info("worker heartbeat (job_try=%s)", ctx.get("job_try"))
    return "ok"
