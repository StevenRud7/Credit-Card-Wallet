"""Migration tests: up/down/up round trip, and no drift between models and migrations."""

from __future__ import annotations

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import Connection, inspect, text
from sqlalchemy.ext.asyncio import create_async_engine

from app.db.base import Base
from tests.db.conftest import alembic_config

pytestmark = pytest.mark.db


async def _table_names(url: str) -> set[str]:
    engine = create_async_engine(url)
    async with engine.connect() as conn:
        names = await conn.run_sync(lambda c: set(inspect(c).get_table_names()))
    await engine.dispose()
    return names


def test_upgrade_downgrade_upgrade(pg_url: str) -> None:
    import asyncio

    cfg = alembic_config(pg_url)
    command.downgrade(cfg, "base")
    assert asyncio.run(_table_names(pg_url)) <= {"alembic_version"}

    command.upgrade(cfg, "head")
    tables = asyncio.run(_table_names(pg_url))
    assert set(Base.metadata.tables) <= tables

    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")
    assert set(Base.metadata.tables) <= asyncio.run(_table_names(pg_url))


async def test_models_match_migrations(migrated: str) -> None:
    engine = create_async_engine(migrated)

    def diff(conn: Connection) -> list[object]:
        ctx = MigrationContext.configure(
            conn, opts={"compare_type": True, "compare_server_default": True}
        )
        return list(compare_metadata(ctx, Base.metadata))

    async with engine.connect() as conn:
        changes = await conn.run_sync(diff)
        version = (await conn.execute(text("SELECT version_num FROM alembic_version"))).scalar()
    await engine.dispose()
    assert changes == [], (
        f"Models differ from migrations; run `pnpm --filter @rp/api db:revision`: {changes}"
    )
    assert version is not None
