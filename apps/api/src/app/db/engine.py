"""Async engine and session factory construction (no connection is made until first use)."""

from __future__ import annotations

from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.db.user_scope_guard import GuardedSession, install_user_scope_guard


def make_engine(database_url: str) -> AsyncEngine:
    return create_async_engine(database_url, pool_pre_ping=True)


def make_sessionmaker(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    install_user_scope_guard(GuardedSession)
    return async_sessionmaker(engine, expire_on_commit=False, sync_session_class=GuardedSession)
