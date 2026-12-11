"""Seed the local dev user.  Usage: uv run python -m app.scripts.seed_dev  (or `pnpm db:seed`)."""

from __future__ import annotations

import asyncio
import sys

from app.config import get_settings
from app.db.engine import make_engine, make_sessionmaker
from app.services.dev_seed import seed_dev_user


async def _main() -> int:
    settings = get_settings()
    if settings.is_production_like:
        print(f"Refusing to seed a dev user when APP_ENV={settings.app_env}.", file=sys.stderr)
        return 1
    engine = make_engine(settings.database_url)
    try:
        async with make_sessionmaker(engine)() as session:
            user_id = await seed_dev_user(session)
    finally:
        await engine.dispose()
    print(f"Dev user ready: {user_id}")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(_main()))
