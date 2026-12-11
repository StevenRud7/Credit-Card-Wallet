import uuid
from pathlib import Path
from typing import cast

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from starlette.requests import HTTPConnection

from app.auth.accounts import (
    SESSION_COOKIE,
    SESSION_COOKIE_SECURE,
    AccountsAuthProvider,
    extract_token,
)
from app.auth.base import CurrentUser
from app.auth.dev_local import DevLocalAuthProvider, DevLocalNotAllowedError
from app.auth.factory import build_auth_provider
from app.db.base import Base
from app.errors import ProblemError
from app.main import create_app
from app.models import User
from app.security.tokens import hash_token
from tests.conftest import make_settings


@pytest.mark.parametrize("env", ["staging", "production"])
def test_dev_local_refuses_to_start_outside_dev(env: str) -> None:
    with pytest.raises(DevLocalNotAllowedError):
        build_auth_provider(make_settings(app_env=env, auth_mode="dev_local"))
    with pytest.raises(DevLocalNotAllowedError):
        create_app(make_settings(app_env=env, auth_mode="dev_local"))


@pytest.mark.parametrize("env", ["development", "test"])
def test_dev_local_allowed_in_dev(env: str, caplog: pytest.LogCaptureFixture) -> None:
    provider = build_auth_provider(make_settings(app_env=env, auth_mode="dev_local"))
    assert isinstance(provider, DevLocalAuthProvider)
    assert "AUTH_MODE=dev_local" in caplog.text


def test_accounts_mode_allowed_in_production() -> None:
    provider = build_auth_provider(make_settings(app_env="production", auth_mode="accounts"))
    assert isinstance(provider, AccountsAuthProvider)


def _conn(headers: dict[str, str]) -> HTTPConnection:
    raw = [(k.lower().encode(), v.encode()) for k, v in headers.items()]
    return HTTPConnection({"type": "http", "headers": raw})


def test_extract_token_sources() -> None:
    assert extract_token(_conn({"Authorization": "Bearer abc"})) == "abc"
    assert extract_token(_conn({"Cookie": f"{SESSION_COOKIE}=xyz"})) == "xyz"
    assert extract_token(_conn({"Cookie": f"{SESSION_COOKIE_SECURE}=sec"})) == "sec"
    assert extract_token(_conn({"Authorization": "Bearer "})) is None
    assert extract_token(_conn({})) is None


class _FakeStore:
    def __init__(self, token: str, user: CurrentUser) -> None:
        self.expected = hash_token(token)
        self.user = user
        self.seen: list[bytes] = []

    async def resolve(self, session: AsyncSession, token_hash: bytes) -> CurrentUser | None:
        self.seen.append(token_hash)
        return self.user if token_hash == self.expected else None


async def test_accounts_provider_resolves_by_token_hash() -> None:
    user = CurrentUser(id=uuid.uuid4())
    store = _FakeStore("good-token", user)
    provider = AccountsAuthProvider(store)
    session = cast(AsyncSession, None)  # the fake store never touches it
    good = _conn({"Authorization": "Bearer good-token"})
    assert await provider.authenticate(good, session) == user
    assert await provider.authenticate(_conn({"Authorization": "Bearer bad"}), session) is None
    assert await provider.authenticate(_conn({}), session) is None
    # Only hashes reach the store, never the raw token.
    assert all(len(h) == 32 for h in store.seen)


async def test_dev_local_provider_resolves_seeded_user(tmp_path: Path) -> None:
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'auth.db'}")
    async with engine.begin() as conn:
        await conn.run_sync(
            lambda c: Base.metadata.create_all(c, tables=[Base.metadata.tables["users"]])
        )
    factory = async_sessionmaker(engine, expire_on_commit=False)
    provider = DevLocalAuthProvider()

    async with factory() as session:
        with pytest.raises(ProblemError) as missing:
            await provider.authenticate(_conn({}), session)
        assert missing.value.status == 503

        session.add(User(display_name="Other user"))
        dev = User(display_name="Local Dev", is_dev_local_user=True)
        session.add(dev)
        await session.commit()

        current = await provider.authenticate(_conn({}), session)
        assert current is not None
        assert current.id == dev.id
        assert current.is_dev_local
    await engine.dispose()


async def test_protected_route_requires_auth_in_accounts_mode() -> None:
    from fastapi import APIRouter

    from app.auth.dependencies import CurrentUserDep

    app = create_app(make_settings(auth_mode="accounts"))
    user = CurrentUser(id=uuid.uuid4())
    app.state.auth_provider = AccountsAuthProvider(_FakeStore("good-token", user))
    router = APIRouter()

    @router.get("/whoami")
    async def whoami(user: CurrentUserDep) -> dict[str, str]:
        return {"id": str(user.id)}

    app.include_router(router)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://t") as client:
        resp = await client.get("/whoami", headers={"Authorization": "Bearer nope"})
        ok = await client.get("/whoami", headers={"Authorization": "Bearer good-token"})
    assert resp.status_code == 401
    assert resp.headers["content-type"] == "application/problem+json"
    assert ok.json() == {"id": str(user.id)}
