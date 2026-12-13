"""Accounts mode end to end: register, verify, login (web + mobile), CSRF, sessions,
password reset, rate limits, /me, export and deletion (PROJECT_BRIEF.md 10.1-10.2)."""

from __future__ import annotations

import re
from collections.abc import AsyncIterator, Callable
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.auth.csrf import CSRF_COOKIE
from app.models import AuthSession, HouseholdMember, OneTimeToken, User, UserEmail
from app.security.keys import EnvKeyProvider
from app.services.mailer import MemoryMailer
from app.services.rate_limit import MemoryRateLimiter

EMAIL = "Ada.Lovelace@Example.com"
PASSWORD = "correct horse battery staple 42"
NEW_PASSWORD = "an entirely different passphrase 7"
TOKEN_RE = re.compile(r"token=([A-Za-z0-9_\-]+)")


@pytest.fixture
def accounts_app(
    app_factory: Callable[..., FastAPI], sessionmaker: async_sessionmaker[AsyncSession]
) -> FastAPI:
    app = app_factory(auth_mode="accounts")
    app.state.sessionmaker = sessionmaker
    app.state.mailer = MemoryMailer()
    app.state.rate_limiter = MemoryRateLimiter()
    return app


@pytest.fixture
async def client(accounts_app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=accounts_app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as c:
        yield c


def mails(app: FastAPI) -> MemoryMailer:
    mailer = app.state.mailer
    assert isinstance(mailer, MemoryMailer)
    return mailer


def last_token(app: FastAPI) -> str:
    match = TOKEN_RE.search(mails(app).sent[-1].body)
    assert match, mails(app).sent[-1].body
    return match.group(1)


async def register(client: httpx.AsyncClient, email: str = EMAIL) -> httpx.Response:
    return await client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "password": PASSWORD,
            "display_name": "Ada",
            "timezone": "America/New_York",
        },
    )


async def login(
    client: httpx.AsyncClient, password: str = PASSWORD, kind: str = "web"
) -> httpx.Response:
    return await client.post(
        "/api/v1/auth/login", json={"email": EMAIL, "password": password, "client": kind}
    )


def csrf(client: httpx.AsyncClient) -> dict[str, str]:
    return {"X-CSRF-Token": client.cookies.get(CSRF_COOKIE) or ""}


async def test_register_is_enumeration_resistant_and_encrypts_email(
    client: httpx.AsyncClient,
    accounts_app: FastAPI,
    session: AsyncSession,
    caplog: pytest.LogCaptureFixture,
) -> None:
    first = await register(client)
    second = await register(client, email="  ada.lovelace@example.COM ")
    assert first.status_code == second.status_code == 202
    assert first.json() == second.json()
    # One account; the second attempt only notifies the owner.
    assert await session.scalar(select(func.count()).select_from(User)) == 1
    # New accounts get their primary household member (owner of wallet cards).
    user_id = (await session.execute(select(User.id))).scalar_one()
    member = (
        await session.execute(select(HouseholdMember).where(HouseholdMember.user_id == user_id))
    ).scalar_one()
    assert member.is_primary
    subjects = [m.subject for m in mails(accounts_app).sent]
    assert subjects == ["Confirm your email", "You already have an account"]
    assert all(m.to == EMAIL for m in mails(accounts_app).sent)
    # Stored encrypted, never in plain text, and never logged.
    row = (await session.execute(select(UserEmail))).scalar_one()
    assert EMAIL.encode() not in row.email_ciphertext
    assert EMAIL.lower() not in caplog.text.lower()


async def test_weak_password_is_rejected_with_reasons(client: httpx.AsyncClient) -> None:
    resp = await client.post(
        "/api/v1/auth/register",
        json={"email": EMAIL, "password": "password", "display_name": "Ada"},
    )
    assert resp.status_code == 422
    assert set(resp.json()["password_problems"]) == {"too_short", "too_common"}


async def test_verify_email_link_is_single_use(
    client: httpx.AsyncClient, accounts_app: FastAPI, session: AsyncSession
) -> None:
    await register(client)
    token = last_token(accounts_app)
    assert (
        await client.post("/api/v1/auth/verify-email", json={"token": token})
    ).status_code == 200
    again = await client.post("/api/v1/auth/verify-email", json={"token": token})
    assert again.status_code == 400
    user = (await session.execute(select(User))).scalar_one()
    await session.refresh(user)
    assert user.email_verified_at is not None


async def test_expired_verification_link_fails(
    client: httpx.AsyncClient, accounts_app: FastAPI, session: AsyncSession
) -> None:
    await register(client)
    token = last_token(accounts_app)
    await session.execute(
        update(OneTimeToken).values(expires_at=datetime.now(UTC) - timedelta(minutes=1))
    )
    await session.commit()
    resp = await client.post("/api/v1/auth/verify-email", json={"token": token})
    assert resp.status_code == 400


async def test_web_login_sets_httponly_cookie_and_session_works(
    client: httpx.AsyncClient,
) -> None:
    await register(client)
    resp = await login(client)
    assert resp.status_code == 200
    assert resp.json()["token"] is None  # web never sees the token
    cookies = resp.headers.get_list("set-cookie")
    session_cookie = next(c for c in cookies if c.startswith("rp_session="))
    assert "HttpOnly" in session_cookie
    assert "samesite=lax" in session_cookie.lower()
    assert any(c.startswith(f"{CSRF_COOKIE}=") and "HttpOnly" not in c for c in cookies)

    me = await client.get("/api/v1/auth/session")
    assert me.status_code == 200
    assert me.json()["user"]["display_name"] == "Ada"
    assert me.json()["user"]["email_verified"] is False


async def test_unknown_email_and_wrong_password_look_the_same(
    client: httpx.AsyncClient,
) -> None:
    await register(client)
    wrong = await login(client, password="not the right password at all")
    unknown = await client.post(
        "/api/v1/auth/login", json={"email": "nobody@example.com", "password": PASSWORD}
    )
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json()["detail"] == unknown.json()["detail"]


async def test_csrf_required_for_cookie_auth_but_not_bearer(
    client: httpx.AsyncClient, accounts_app: FastAPI
) -> None:
    await register(client)
    await login(client)
    blocked = await client.post("/api/v1/auth/logout")
    assert blocked.status_code == 403
    assert (await client.post("/api/v1/auth/logout", headers=csrf(client))).status_code == 204
    assert (await client.get("/api/v1/auth/session")).status_code == 401

    # Mobile: bearer token in the body, no cookie, no CSRF needed.
    transport = httpx.ASGITransport(app=accounts_app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as mobile:
        resp = await mobile.post(
            "/api/v1/auth/login",
            json={"email": EMAIL, "password": PASSWORD, "client": "mobile"},
        )
        token = resp.json()["token"]
        assert token
        assert "set-cookie" not in resp.headers
        bearer = {"Authorization": f"Bearer {token}"}
        assert (await mobile.get("/api/v1/auth/session", headers=bearer)).status_code == 200
        out = await mobile.post("/api/v1/auth/logout", headers=bearer)
        assert out.status_code == 204
        assert (await mobile.get("/api/v1/auth/session", headers=bearer)).status_code == 401


async def test_login_rotates_the_session_and_logout_all_revokes_everything(
    client: httpx.AsyncClient, accounts_app: FastAPI, session: AsyncSession
) -> None:
    await register(client)
    await login(client)
    first = client.cookies.get("rp_session")
    await login(client)
    assert client.cookies.get("rp_session") != first
    live = select(func.count()).select_from(AuthSession).where(AuthSession.revoked_at.is_(None))
    assert await session.scalar(live) == 1  # the old session was replaced, not kept

    # A second device (its own client, no cookie) gets its own session.
    transport = httpx.ASGITransport(app=accounts_app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as phone:
        await login(phone, kind="mobile")
    assert await session.scalar(live) == 2
    resp = await client.post("/api/v1/auth/logout-all", headers=csrf(client))
    assert resp.status_code == 204
    assert await session.scalar(live) == 0


async def test_password_reset_changes_password_and_signs_out(
    client: httpx.AsyncClient, accounts_app: FastAPI, session: AsyncSession
) -> None:
    await register(client)
    await login(client)
    unknown = await client.post(
        "/api/v1/auth/request-password-reset", json={"email": "nobody@example.com"}
    )
    known = await client.post("/api/v1/auth/request-password-reset", json={"email": EMAIL})
    assert unknown.status_code == known.status_code == 202
    assert unknown.json() == known.json()
    assert mails(accounts_app).sent[-1].subject == "Reset your password"
    token = last_token(accounts_app)

    resp = await client.post(
        "/api/v1/auth/reset-password", json={"token": token, "password": NEW_PASSWORD}
    )
    assert resp.status_code == 200
    live = select(func.count()).select_from(AuthSession).where(AuthSession.revoked_at.is_(None))
    assert await session.scalar(live) == 0
    reused = await client.post(
        "/api/v1/auth/reset-password", json={"token": token, "password": NEW_PASSWORD}
    )
    assert reused.status_code == 400
    assert (await login(client)).status_code == 401
    assert (await login(client, password=NEW_PASSWORD)).status_code == 200


async def test_login_is_rate_limited(client: httpx.AsyncClient) -> None:
    await register(client)
    codes = [(await login(client, password="wrong password guess!")).status_code for _ in range(9)]
    assert codes[:8] == [401] * 8
    assert codes[8] == 429


async def test_auth_endpoints_do_not_exist_in_dev_local(
    app_factory: Callable[..., FastAPI],
) -> None:
    app = app_factory(auth_mode="dev_local")
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as c:
        resp = await c.post("/api/v1/auth/login", json={"email": EMAIL, "password": PASSWORD})
    assert resp.status_code == 404


async def test_me_update_export_and_delete(
    client: httpx.AsyncClient, session: AsyncSession
) -> None:
    await register(client)
    await login(client)
    me = (await client.get("/api/v1/me")).json()
    assert me["email"] == EMAIL
    assert me["auth_mode"] == "accounts"

    bad = await client.patch("/api/v1/me", json={"timezone": "Mars/Base"}, headers=csrf(client))
    assert bad.status_code == 422
    ok = await client.patch(
        "/api/v1/me",
        json={"display_name": "Ada L.", "timezone": "Europe/London"},
        headers=csrf(client),
    )
    assert ok.json()["display_name"] == "Ada L."
    assert ok.json()["timezone"] == "Europe/London"
    assert me["theme"] == "system"
    dark = await client.patch("/api/v1/me", json={"theme": "dark"}, headers=csrf(client))
    assert dark.json()["theme"] == "dark"
    assert (await client.get("/api/v1/me")).json()["theme"] == "dark"
    bad_theme = await client.patch("/api/v1/me", json={"theme": "neon"}, headers=csrf(client))
    assert bad_theme.status_code == 422

    export = await client.get("/api/v1/me/export")
    assert export.status_code == 200
    assert "attachment" in export.headers["content-disposition"]
    body = export.text
    assert export.json()["profile"]["email"] == EMAIL
    assert "audit_events" in export.json()["tables"]
    for secret in ("password_hash", "token_hash", "email_ciphertext", "email_blind_index"):
        assert secret not in body

    wrong = await client.request(
        "DELETE", "/api/v1/me", json={"password": "not my password at all"}, headers=csrf(client)
    )
    assert wrong.status_code == 403
    gone = await client.request(
        "DELETE", "/api/v1/me", json={"password": PASSWORD}, headers=csrf(client)
    )
    assert gone.status_code == 204
    assert await session.scalar(select(func.count()).select_from(User)) == 0
    assert await session.scalar(select(func.count()).select_from(UserEmail)) == 0
    assert await session.scalar(select(func.count()).select_from(AuthSession)) == 0


async def test_rotate_email_keys(
    client: httpx.AsyncClient, accounts_app: FastAPI, session: AsyncSession
) -> None:
    from app.scripts.rotate_email_keys import rotate_email_keys
    from app.services.profile import load_profile

    await register(client)
    old: EnvKeyProvider = accounts_app.state.keys
    rotated_keys = EnvKeyProvider({1: old.master_key(1), 2: b"\x07" * 32}, current_version=2)
    assert await rotate_email_keys(session, rotated_keys) == 1
    assert await rotate_email_keys(session, rotated_keys) == 0
    row = (await session.execute(select(UserEmail))).scalar_one()
    await session.refresh(row)
    assert row.email_key_version == 2
    # Readable with only the new key: the old one can be retired.
    new_only = EnvKeyProvider({2: b"\x07" * 32}, current_version=2)
    profile = await load_profile(session, row.user_id, new_only)
    assert profile is not None
    assert profile.email == EMAIL
