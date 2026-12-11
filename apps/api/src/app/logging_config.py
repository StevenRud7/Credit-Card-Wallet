"""Logging setup with mandatory redaction.

Every handler we install uses `RedactingFormatter`, which scrubs email-shaped strings
and 12-19 digit runs from the FINAL formatted output (message, args, extras and
tracebacks alike), so nothing slips through via `%s` args or exception text.

Development: human-readable lines. Other environments: one JSON object per line.
"""

from __future__ import annotations

import json
import logging
import sys
from datetime import UTC, datetime
from typing import Any, override

from app.config import Settings
from app.security.redaction import redact

# Loggers whose output we take over (uvicorn/arq install their own handlers otherwise).
_MANAGED_LOGGERS = ("uvicorn", "uvicorn.error", "uvicorn.access", "arq", "sqlalchemy", "app")


class RedactingFormatter(logging.Formatter):
    @override
    def format(self, record: logging.LogRecord) -> str:
        return redact(super().format(record))


class JsonRedactingFormatter(logging.Formatter):
    @override
    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "ts": datetime.fromtimestamp(record.created, tz=UTC).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "msg": record.getMessage(),
        }
        if record.exc_info:
            payload["exc"] = self.formatException(record.exc_info)
        return redact(json.dumps(payload, default=str))


def configure_logging(settings: Settings) -> None:
    handler = logging.StreamHandler(sys.stdout)
    if settings.app_env == "development":
        handler.setFormatter(
            RedactingFormatter("%(asctime)s %(levelname)-7s %(name)s: %(message)s")
        )
    else:
        handler.setFormatter(JsonRedactingFormatter())

    root = logging.getLogger()
    root.handlers[:] = [handler]
    root.setLevel(settings.log_level)

    for name in _MANAGED_LOGGERS:
        logger = logging.getLogger(name)
        logger.handlers[:] = []
        logger.propagate = True
    # SQL echo can include bound parameters; keep it quiet unless explicitly debugging.
    logging.getLogger("sqlalchemy").setLevel(logging.WARNING)
