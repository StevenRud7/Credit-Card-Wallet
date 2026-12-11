from __future__ import annotations

from collections.abc import AsyncIterator, Callable
from pathlib import Path

import httpx
import pytest
from fastapi import APIRouter, FastAPI
from pydantic import BaseModel

from app.db.base import Base
from app.models import DataAttribution
from app.services.health import HealthChecker

PROBLEM = "application/problem+json"


async def test_health_ok(client: httpx.AsyncClient) -> None:
    resp = await client.get("/api/v1/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert body["checks"] == {"database": "ok", "redis": "ok"}
    assert body["auth_mode"] == "dev_local"


async def test_health_degraded_when_a_dependency_fails(app: FastAPI) -> None:
    async def ok() -> None:
        return None

    async def broken() -> None:
        raise ConnectionError("down")

    app.state.health_checker = HealthChecker({"database": ok, "redis": broken})
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://t") as c:
        body = (await c.get("/api/v1/health")).json()
    assert body["status"] == "degraded"
    assert body["checks"] == {"database": "ok", "redis": "error"}


async def test_disclaimers(client: httpx.AsyncClient) -> None:
    body = (await client.get("/api/v1/meta/disclaimers")).json()
    assert (
        body["verify_with_issuer"] == "Card terms change. Verify with the issuer before applying."
    )
    assert body["not_financial_advice"].startswith("Not financial advice")


async def test_attributions_read_from_database(
    app_factory: Callable[..., FastAPI], tmp_path: Path
) -> None:
    app = app_factory(database_url=f"sqlite+aiosqlite:///{tmp_path / 'meta.db'}")
    async with app.state.engine.begin() as conn:
        await conn.run_sync(
            lambda c: Base.metadata.create_all(
                c, tables=[Base.metadata.tables["data_attributions"]]
            )
        )
    async with app.state.sessionmaker() as session:
        session.add(
            DataAttribution(
                slug="opencard-db",
                upstream_name="opencard-db",
                repo_url="https://github.com/thedavidweng/opencard-db",
                license="CC BY 4.0",
                license_url="https://creativecommons.org/licenses/by/4.0/",
                commit_sha="abc123",
                what_was_used="Card records (draft input)",
                modified=True,
            )
        )
        await session.commit()

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://t") as c:
        resp = await c.get("/api/v1/meta/attributions")
    assert resp.status_code == 200
    body = resp.json()
    assert [a["slug"] for a in body["attributions"]] == ["opencard-db"]
    assert body["attributions"][0]["modified"] is True
    assert "may differ" in body["disclaimer"]
    await app.state.engine.dispose()


# ---- Error handling (RFC 9457) ----


class _Payload(BaseModel):
    amount_cents: int


@pytest.fixture
def app_with_test_routes(app: FastAPI) -> FastAPI:
    router = APIRouter()

    @router.post("/echo")
    async def echo(payload: _Payload) -> _Payload:
        return payload

    @router.get("/boom")
    async def boom() -> None:
        raise RuntimeError("secret detail for jane@example.com")

    app.include_router(router, prefix="/test")
    return app


@pytest.fixture
async def test_client(app_with_test_routes: FastAPI) -> httpx.AsyncClient:
    transport = httpx.ASGITransport(app=app_with_test_routes, raise_app_exceptions=False)
    return httpx.AsyncClient(transport=transport, base_url="http://testserver")


async def test_404_is_problem_json(client: httpx.AsyncClient) -> None:
    resp = await client.get("/api/v1/nope")
    assert resp.status_code == 404
    assert resp.headers["content-type"] == PROBLEM
    body = resp.json()
    assert body["status"] == 404
    assert body["title"] == "Not Found"
    assert body["instance"] == "/api/v1/nope"


async def test_validation_error_omits_input_values(test_client: httpx.AsyncClient) -> None:
    resp = await test_client.post("/test/echo", json={"amount_cents": "4111111111111111x"})
    assert resp.status_code == 422
    assert resp.headers["content-type"] == PROBLEM
    body = resp.json()
    assert body["errors"][0]["loc"] == ["body", "amount_cents"]
    assert "4111111111111111" not in resp.text


async def test_unhandled_error_hides_details(
    test_client: httpx.AsyncClient, caplog: pytest.LogCaptureFixture
) -> None:
    resp = await test_client.get("/test/boom")
    assert resp.status_code == 500
    assert resp.headers["content-type"] == PROBLEM
    assert "secret" not in resp.text
    assert "jane@example.com" not in resp.text


async def test_body_size_limit(test_client: httpx.AsyncClient) -> None:
    # Test settings cap bodies at 2048 bytes.
    big = '{"amount_cents": 1, "pad": "' + "x" * 4000 + '"}'
    resp = await test_client.post(
        "/test/echo", content=big, headers={"content-type": "application/json"}
    )
    assert resp.status_code == 413
    assert resp.headers["content-type"] == PROBLEM


async def test_body_size_limit_streamed_without_content_length(
    test_client: httpx.AsyncClient,
) -> None:
    async def chunks() -> AsyncIterator[bytes]:
        yield b'{"amount_cents": 1, "pad": "'
        for _ in range(10):
            yield b"x" * 500
        yield b'"}'

    resp = await test_client.post(
        "/test/echo", content=chunks(), headers={"content-type": "application/json"}
    )
    assert resp.status_code == 413
    assert resp.headers["content-type"] == PROBLEM
    assert resp.json()["detail"] == "Request body exceeds 2048 bytes."


async def test_security_headers(client: httpx.AsyncClient) -> None:
    resp = await client.get("/api/v1/health")
    assert resp.headers["x-content-type-options"] == "nosniff"
    assert resp.headers["x-frame-options"] == "DENY"
    assert resp.headers["referrer-policy"] == "no-referrer"
    assert "default-src 'none'" in resp.headers["content-security-policy"]
    assert resp.headers["cache-control"] == "no-store"
    assert "strict-transport-security" not in resp.headers  # only in production


async def test_hsts_in_production(app_factory: Callable[..., FastAPI]) -> None:
    app = app_factory(app_env="production", auth_mode="accounts")
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://t") as c:
        resp = await c.get("/api/v1/health")
    assert "max-age" in resp.headers["strict-transport-security"]
    # API docs are disabled outside development/test.
    async with httpx.AsyncClient(transport=transport, base_url="http://t") as c:
        assert (await c.get("/docs")).status_code == 404


async def test_cors_allow_list(client: httpx.AsyncClient) -> None:
    preflight = {"access-control-request-method": "GET"}
    allowed = await client.options(
        "/api/v1/health", headers={"origin": "http://localhost:3000", **preflight}
    )
    assert allowed.headers["access-control-allow-origin"] == "http://localhost:3000"
    blocked = await client.options(
        "/api/v1/health", headers={"origin": "https://evil.example", **preflight}
    )
    assert "access-control-allow-origin" not in blocked.headers
