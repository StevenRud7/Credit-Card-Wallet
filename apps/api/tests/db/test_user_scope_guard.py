"""The user-scope guard and UserOwnedRepository, on a throwaway SQLite schema.

Test-only models use their own declarative base so they never leak into the real
metadata (and therefore never into Alembic migrations).
"""

from __future__ import annotations

import uuid
from collections.abc import AsyncIterator, Iterator
from pathlib import Path
from uuid import UUID

import pytest
from sqlalchemy import ForeignKey, String, create_engine, delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

from app.db.engine import make_sessionmaker
from app.db.mixins import UserOwnedMixin, UUIDPrimaryKeyMixin
from app.db.user_scope_guard import (
    SKIP_USER_SCOPE_CHECK,
    GuardedSession,
    MissingUserScopeError,
    install_user_scope_guard,
)
from app.repositories.base import UserOwnedRepository


class _TBase(DeclarativeBase):
    pass


class TUser(UUIDPrimaryKeyMixin, _TBase):
    __tablename__ = "users"
    name: Mapped[str] = mapped_column(String(50))


class TNote(UUIDPrimaryKeyMixin, UserOwnedMixin, _TBase):
    __tablename__ = "t_notes"
    body: Mapped[str] = mapped_column(String(200))
    tags: Mapped[list[TTag]] = relationship(back_populates="note")


class TTag(UUIDPrimaryKeyMixin, UserOwnedMixin, _TBase):
    __tablename__ = "t_tags"
    note_id: Mapped[UUID] = mapped_column(ForeignKey("t_notes.id"))
    label: Mapped[str] = mapped_column(String(50))
    note: Mapped[TNote] = relationship(back_populates="tags")


class TCatalog(UUIDPrimaryKeyMixin, _TBase):
    """Not user-owned: never checked."""

    __tablename__ = "t_catalog"
    name: Mapped[str] = mapped_column(String(50))


class NoteRepo(UserOwnedRepository[TNote]):
    model = TNote


ALICE = uuid.uuid4()
BOB = uuid.uuid4()


@pytest.fixture
def sync_session(tmp_path: Path) -> Iterator[GuardedSession]:
    engine = create_engine(f"sqlite:///{tmp_path / 'g.db'}")
    _TBase.metadata.create_all(engine)
    install_user_scope_guard(GuardedSession)
    with GuardedSession(engine) as session:
        alice, bob = TUser(id=ALICE, name="alice"), TUser(id=BOB, name="bob")
        note = TNote(user_id=ALICE, body="alice note")
        session.add_all([alice, bob, note, TNote(user_id=BOB, body="bob note")])
        session.add(TTag(user_id=ALICE, note=note, label="t"))
        session.add(TCatalog(name="public"))
        session.commit()
        yield session
    engine.dispose()


def test_unscoped_select_is_rejected(sync_session: GuardedSession) -> None:
    with pytest.raises(MissingUserScopeError, match="t_notes"):
        sync_session.execute(select(TNote)).all()


def test_scoped_select_is_allowed(sync_session: GuardedSession) -> None:
    rows = sync_session.execute(select(TNote).where(TNote.user_id == ALICE)).scalars().all()
    assert [r.body for r in rows] == ["alice note"]
    rows = sync_session.execute(select(TNote).where(TNote.user_id.in_([ALICE]))).scalars().all()
    assert len(rows) == 1


def test_session_get_is_rejected(sync_session: GuardedSession) -> None:
    sync_session.expunge_all()
    any_id = uuid.uuid4()
    with pytest.raises(MissingUserScopeError):
        sync_session.get(TNote, any_id)


def test_join_requires_scope_on_every_owned_table(sync_session: GuardedSession) -> None:
    stmt = select(TNote, TTag).join(TTag, TTag.note_id == TNote.id).where(TNote.user_id == ALICE)
    with pytest.raises(MissingUserScopeError, match="t_tags"):
        sync_session.execute(stmt).all()
    ok = stmt.where(TTag.user_id == ALICE)
    assert len(sync_session.execute(ok).all()) == 1


def test_column_to_column_comparison_is_not_a_scope(sync_session: GuardedSession) -> None:
    stmt = select(TNote).join(TTag, TTag.user_id == TNote.user_id)
    with pytest.raises(MissingUserScopeError):
        sync_session.execute(stmt).all()


def test_update_and_delete_are_checked(sync_session: GuardedSession) -> None:
    with pytest.raises(MissingUserScopeError):
        sync_session.execute(update(TNote).values(body="x"))
    with pytest.raises(MissingUserScopeError):
        sync_session.execute(delete(TNote))
    sync_session.execute(update(TNote).where(TNote.user_id == ALICE).values(body="edited"))


def test_explicit_skip_is_allowed(sync_session: GuardedSession) -> None:
    rows = sync_session.execute(
        select(TNote), execution_options={SKIP_USER_SCOPE_CHECK: True}
    ).all()
    assert len(rows) == 2


def test_non_owned_tables_are_not_checked(sync_session: GuardedSession) -> None:
    assert len(sync_session.execute(select(TCatalog)).all()) == 1
    assert len(sync_session.execute(select(TUser)).all()) == 2


def test_relationship_lazy_load_is_allowed(sync_session: GuardedSession) -> None:
    sync_session.expunge_all()
    note = sync_session.execute(select(TNote).where(TNote.user_id == ALICE)).scalar_one()
    assert [t.label for t in note.tags] == ["t"]


# ---- Repository (async) ----


@pytest.fixture
async def async_session(tmp_path: Path) -> AsyncIterator[AsyncSession]:
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'r.db'}")
    async with engine.begin() as conn:
        await conn.run_sync(_TBase.metadata.create_all)
    factory = make_sessionmaker(engine)
    async with factory() as session:
        session.add_all([TUser(id=ALICE, name="alice"), TUser(id=BOB, name="bob")])
        await session.commit()
        yield session
    await engine.dispose()


def test_repository_requires_uuid_user_id() -> None:
    with pytest.raises(TypeError):
        NoteRepo(None, None)  # type: ignore[arg-type]


async def test_repository_isolates_users(async_session: AsyncSession) -> None:
    alice_repo, bob_repo = NoteRepo(async_session, ALICE), NoteRepo(async_session, BOB)
    # Ownership comes from the repository, not from the object.
    note = await alice_repo.add(TNote(user_id=BOB, body="mine"))
    assert note.user_id == ALICE
    await async_session.commit()

    assert (await alice_repo.get(note.id)) is not None
    assert await bob_repo.get(note.id) is None  # someone else's row looks like "not found"
    assert [n.body for n in await alice_repo.list()] == ["mine"]
    assert await bob_repo.list() == []

    assert await bob_repo.delete(note.id) is False
    assert await alice_repo.delete(note.id) is True


async def test_raw_unscoped_query_fails_on_app_sessions(async_session: AsyncSession) -> None:
    with pytest.raises(MissingUserScopeError):
        await async_session.execute(select(TNote))
