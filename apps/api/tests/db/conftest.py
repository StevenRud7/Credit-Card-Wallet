"""Fixtures for tests that need the real Postgres test database.

The test database (`rewards_test`, created by infra/postgres/init) is migrated once per
session; each test starts from empty tables. If Postgres isn't reachable these tests are
skipped locally, but FAIL when REQUIRE_DB=1 (as in CI).
"""

from __future__ import annotations

import asyncio
import os
from collections.abc import AsyncIterator
from datetime import date
from decimal import Decimal
from pathlib import Path
from uuid import UUID

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.db.base import Base
from app.db.engine import make_sessionmaker
from app.models import (
    Card,
    Category,
    HouseholdMember,
    Issuer,
    Network,
    RewardProgram,
    User,
)
from app.models.enums import ProgramKind

API_DIR = Path(__file__).resolve().parents[2]
DEFAULT_TEST_DB = "postgresql+asyncpg://rp:rp_dev_password@127.0.0.1:5432/rewards_test"


def test_database_url() -> str:
    return os.environ.get("TEST_DATABASE_URL", DEFAULT_TEST_DB)


def alembic_config(url: str) -> Config:
    cfg = Config(str(API_DIR / "alembic.ini"))
    cfg.attributes["database_url"] = url
    cfg.attributes["configure_logger"] = False
    return cfg


async def _can_connect(url: str) -> bool:
    engine = create_async_engine(url)
    try:
        async with asyncio.timeout(3), engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
        return True
    except Exception:
        return False
    finally:
        await engine.dispose()


@pytest.fixture(scope="session")
def pg_url() -> str:
    url = test_database_url()
    if not asyncio.run(_can_connect(url)):
        if os.environ.get("REQUIRE_DB") == "1":
            pytest.fail(f"Test database not reachable: {url}")
        pytest.skip("Postgres test database not reachable (run `pnpm db:up`)")
    return url


@pytest.fixture(scope="session")
def migrated(pg_url: str) -> str:
    cfg = alembic_config(pg_url)
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")
    return pg_url


@pytest.fixture
async def engine(migrated: str) -> AsyncIterator[AsyncEngine]:
    eng = create_async_engine(migrated)
    yield eng
    # Leave every table empty for the next test.
    tables = ", ".join(f'"{t.name}"' for t in Base.metadata.sorted_tables)
    async with eng.begin() as conn:
        await conn.execute(text(f"TRUNCATE {tables} RESTART IDENTITY CASCADE"))
    await eng.dispose()


@pytest.fixture
def sessionmaker(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return make_sessionmaker(engine)


@pytest.fixture
async def session(
    sessionmaker: async_sessionmaker[AsyncSession],
) -> AsyncIterator[AsyncSession]:
    async with sessionmaker() as s:
        yield s


# ---- Data builders ----


class Catalog:
    def __init__(self, card: Card, category: Category, program: RewardProgram) -> None:
        self.card = card
        self.category = category
        self.program = program


async def make_catalog(session: AsyncSession) -> Catalog:
    issuer = Issuer(slug="test-bank", name="Test Bank")
    network = Network(slug="visa", name="Visa")
    session.add_all([issuer, network])
    await session.flush()
    program = RewardProgram(
        slug="test-points",
        name="Test Points",
        kind=ProgramKind.POINTS,
        issuer_id=issuer.id,
        default_cpp=Decimal("1.25"),
    )
    category = Category(slug="dining", name="Dining")
    session.add_all([program, category])
    await session.flush()
    card = Card(
        slug="test-card",
        name="Test Card",
        issuer_id=issuer.id,
        network_id=network.id,
        program_id=program.id,
        color="#22314f",
    )
    session.add(card)
    await session.flush()
    return Catalog(card, category, program)


async def make_user(session: AsyncSession, name: str) -> tuple[UUID, UUID]:
    """Create a user + primary member. Returns (user_id, member_id)."""
    user = User(display_name=name)
    session.add(user)
    await session.flush()
    member = HouseholdMember(user_id=user.id, name=name, is_primary=True)
    session.add(member)
    await session.flush()
    return user.id, member.id


TODAY = date(2026, 12, 11)
