from __future__ import annotations

import base64
import os
from collections.abc import AsyncIterator, Callable
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from pydantic import SecretStr

from app.config import Settings
from app.main import create_app
from app.services.health import HealthChecker


def random_key() -> str:
    return base64.urlsafe_b64encode(os.urandom(32)).decode().rstrip("=")


def make_settings(**overrides: Any) -> Settings:
    """Settings for tests: never read the developer's .env file."""
    values: dict[str, Any] = {
        "app_env": "test",
        "auth_mode": "dev_local",
        "database_url": "sqlite+aiosqlite:///:memory:",
        "redis_url": "redis://127.0.0.1:6379/15",
        "email_enc_master_key": SecretStr(random_key()),
        "email_index_key": SecretStr(random_key()),
        "session_secret": SecretStr(random_key()),
        "cors_origins": ["http://localhost:3000"],
        "max_request_bytes": 2048,
    }
    values.update(overrides)
    return Settings(_env_file=None, **values)


async def _ok() -> None:
    return None


@pytest.fixture
def settings() -> Settings:
    return make_settings()


@pytest.fixture
def app_factory() -> Callable[..., FastAPI]:
    def factory(**overrides: Any) -> FastAPI:
        app = create_app(make_settings(**overrides))
        # Default: dependencies healthy, without needing Postgres/Redis running.
        app.state.health_checker = HealthChecker({"database": _ok, "redis": _ok})
        return app

    return factory


@pytest.fixture
def app(app_factory: Callable[..., FastAPI]) -> FastAPI:
    return app_factory()


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as c:
        yield c
