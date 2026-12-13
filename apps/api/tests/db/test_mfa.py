"""TOTP two-factor sign-in end to end (accounts mode): setup, confirm, the two-step login,
replay prevention, recovery codes, disable, rate limits and key rotation."""

from __future__ import annotations

import base64
from collections.abc import AsyncIterator, Callable
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models import AuditEvent, MfaRecoveryCode, MfaTotp, OneTimeToken
from app.models.enums import TokenPurpose
from app.security import totp
from app.security.keys import EnvKeyProvider
from app.services.mailer import MemoryMailer
from app.services.mfa import MfaService
from app.services.rate_limit import MemoryRateLimiter
from tests.db.test_accounts import EMAIL, PASSWORD, csrf, login, mails, register

T0 = 1_900_000_020.0  # start of a 30-second step


class Clock:
    def __init__(self) -> None:
        self.now = T0

    def advance(self, steps: int = 1) -> None:
        self.now += totp.STEP_SECONDS * steps


@pytest.fixture
def clock(monkeypatch: pytest.MonkeyPatch) -> Clock:
    c = Clock()
    monkeypatch.setattr(MfaService, "_time", lambda self: c.now)
    return c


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


def _secret(setup: httpx.Response) -> bytes:
    return base64.b32decode(setup.json()["secret"])


def code_now(secret: bytes, clock: Clock) -> str:
    return totp.totp(secret, clock.now)


async def signed_in(client: httpx.AsyncClient) -> None:
    await register(client)
    assert (await login(client)).status_code == 200


async def enable_2fa(client: httpx.AsyncClient, clock: Clock) -> tuple[bytes, list[str]]:
    setup = await client.post(
        "/api/v1/auth/mfa/setup", json={"password": PASSWORD}, headers=csrf(client)
    )
    assert setup.status_code == 200, setup.text
    secret = _secret(setup)
    confirm = await client.post(
        "/api/v1/auth/mfa/confirm", json={"code": code_now(secret, clock)}, headers=csrf(client)
    )
    assert confirm.status_code == 200, confirm.text
    codes: list[str] = confirm.json()["recovery_codes"]
    return secret, codes


async def logout(client: httpx.AsyncClient) -> None:
    await client.post("/api/v1/auth/logout", headers=csrf(client))
    client.cookies.clear()


async def second_step(
    client: httpx.AsyncClient, mfa_token: str, code: str, kind: str = "web"
) -> httpx.Response:
    return await client.post(
        "/api/v1/auth/login/mfa", json={"mfa_token": mfa_token, "code": code, "client": kind}
    )


async def test_setup_needs_the_password_and_stores_the_secret_encrypted(
    client: httpx.AsyncClient, session: AsyncSession, clock: Clock
) -> None:
    await signed_in(client)
    wrong = await client.post(
        "/api/v1/auth/mfa/setup", json={"password": "not my password at all"}, headers=csrf(client)
    )
    assert wrong.status_code == 403
    setup = await client.post(
        "/api/v1/auth/mfa/setup", json={"password": PASSWORD}, headers=csrf(client)
    )
    assert setup.status_code == 200
    body = setup.json()
    assert body["otpauth_uri"].startswith("otpauth://totp/Rewards%20Planner:Ada?secret=")
    assert body["secret"] in body["otpauth_uri"]
    assert EMAIL.lower() not in body["otpauth_uri"].lower()  # the email stays encrypted

    row = (await session.execute(select(MfaTotp))).scalar_one()
    assert row.enabled_at is None
    assert _secret(setup) not in row.secret_ciphertext
    assert body["secret"].encode() not in row.secret_ciphertext
    status = (await client.get("/api/v1/auth/mfa")).json()
    assert status == {"enabled": False, "pending": True, "recovery_codes_left": 0}
    # Not on until confirmed: login still needs only the password.
    await logout(client)
    assert (await login(client)).json()["mfa_required"] is False


async def test_confirm_turns_it_on_and_returns_hashed_recovery_codes(
    client: httpx.AsyncClient, accounts_app: FastAPI, session: AsyncSession, clock: Clock
) -> None:
    await signed_in(client)
    setup = await client.post(
        "/api/v1/auth/mfa/setup", json={"password": PASSWORD}, headers=csrf(client)
    )
    secret = _secret(setup)
    bad = await client.post(
        "/api/v1/auth/mfa/confirm",
        json={"code": totp.hotp(secret, totp.time_step(clock.now) + 5)},
        headers=csrf(client),
    )
    assert bad.status_code == 400
    ok = await client.post(
        "/api/v1/auth/mfa/confirm", json={"code": code_now(secret, clock)}, headers=csrf(client)
    )
    assert ok.status_code == 200
    codes = ok.json()["recovery_codes"]
    assert len(codes) == 10
    stored = (await session.execute(select(MfaRecoveryCode.code_hash))).scalars().all()
    assert sorted(stored) == sorted(totp.hash_recovery_code(c) for c in codes)
    assert all(c.encode() not in h for c in codes for h in stored)
    status = (await client.get("/api/v1/auth/mfa")).json()
    assert status == {"enabled": True, "pending": False, "recovery_codes_left": 10}
    assert mails(accounts_app).sent[-1].subject == "Two-factor sign-in is on"
    # Setting it up again is refused while it's on.
    again = await client.post(
        "/api/v1/auth/mfa/setup", json={"password": PASSWORD}, headers=csrf(client)
    )
    assert again.status_code == 409


async def test_login_with_2fa_takes_two_steps_and_codes_are_single_use(
    client: httpx.AsyncClient, session: AsyncSession, clock: Clock
) -> None:
    await signed_in(client)
    secret, _ = await enable_2fa(client, clock)
    await logout(client)

    first = await login(client)
    assert first.status_code == 200
    body = first.json()
    assert body["mfa_required"] is True
    assert body["user"] is None
    assert body["token"] is None
    assert not any(c.startswith("rp_session=") for c in first.headers.get_list("set-cookie"))
    assert (await client.get("/api/v1/auth/session")).status_code == 401

    # The code used to confirm setup can't be used again (same 30-second step).
    reused = await second_step(client, body["mfa_token"], code_now(secret, clock))
    assert reused.status_code == 401
    clock.advance()
    code = code_now(secret, clock)
    ok = await second_step(client, body["mfa_token"], code)
    assert ok.status_code == 200, ok.text
    assert ok.json()["user"]["display_name"] == "Ada"
    assert (await client.get("/api/v1/auth/session")).status_code == 200
    # The challenge is spent.
    assert (await second_step(client, body["mfa_token"], code)).status_code == 401

    # A fresh login can't replay that code either.
    await logout(client)
    again = (await login(client)).json()
    assert (await second_step(client, again["mfa_token"], code)).status_code == 401
    events = (await session.execute(select(AuditEvent.event_type))).scalars().all()
    assert "login_password_ok" in events
    assert "mfa_failed" in events


async def test_mobile_gets_its_bearer_token_after_the_second_step(
    client: httpx.AsyncClient, clock: Clock
) -> None:
    await signed_in(client)
    secret, _ = await enable_2fa(client, clock)
    await logout(client)
    first = (await login(client, kind="mobile")).json()
    assert first["mfa_required"] is True
    assert first["token"] is None
    clock.advance()
    done = await second_step(client, first["mfa_token"], code_now(secret, clock), kind="mobile")
    assert done.status_code == 200
    assert done.json()["token"]


async def test_wrong_password_still_looks_like_any_failed_login(
    client: httpx.AsyncClient, clock: Clock
) -> None:
    await signed_in(client)
    await enable_2fa(client, clock)
    await logout(client)
    wrong = await login(client, password="not the right password at all")
    unknown = await client.post(
        "/api/v1/auth/login", json={"email": "nobody@example.com", "password": PASSWORD}
    )
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()


async def test_mfa_endpoints_do_not_exist_in_dev_local(
    app_factory: Callable[..., FastAPI],
) -> None:
    app = app_factory(auth_mode="dev_local")
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as c:
        assert (await c.get("/api/v1/auth/mfa")).status_code == 404
        resp = await c.post("/api/v1/auth/login/mfa", json={"mfa_token": "x" * 40, "code": "1"})
        assert resp.status_code == 404


async def test_recovery_code_signs_in_once_and_warns_by_email(
    client: httpx.AsyncClient, accounts_app: FastAPI, clock: Clock
) -> None:
    await signed_in(client)
    _, codes = await enable_2fa(client, clock)
    await logout(client)
    challenge = (await login(client)).json()["mfa_token"]
    ok = await second_step(client, challenge, codes[0].upper())
    assert ok.status_code == 200
    assert mails(accounts_app).sent[-1].subject == "A recovery code was used to sign in"
    assert "9 unused recovery codes" in mails(accounts_app).sent[-1].body
    assert (await client.get("/api/v1/auth/mfa")).json()["recovery_codes_left"] == 9

    await logout(client)
    challenge = (await login(client)).json()["mfa_token"]
    assert (await second_step(client, challenge, codes[0])).status_code == 401


async def test_expired_challenge_is_refused(
    client: httpx.AsyncClient, session: AsyncSession, clock: Clock
) -> None:
    await signed_in(client)
    secret, _ = await enable_2fa(client, clock)
    await logout(client)
    challenge = (await login(client)).json()["mfa_token"]
    await session.execute(
        update(OneTimeToken)
        .where(OneTimeToken.purpose == TokenPurpose.MFA_LOGIN)
        .values(expires_at=datetime.now(UTC) - timedelta(seconds=1))
    )
    await session.commit()
    clock.advance()
    resp = await second_step(client, challenge, code_now(secret, clock))
    assert resp.status_code == 401
    assert "expired" in resp.json()["detail"]


async def test_second_step_is_rate_limited_per_challenge(
    client: httpx.AsyncClient, clock: Clock
) -> None:
    await signed_in(client)
    secret, _ = await enable_2fa(client, clock)
    await logout(client)
    challenge = (await login(client)).json()["mfa_token"]
    wrong = totp.hotp(secret, totp.time_step(clock.now) + 9)
    statuses = [(await second_step(client, challenge, wrong)).status_code for _ in range(6)]
    assert statuses == [401] * 5 + [429]
    clock.advance()
    # Even the right code is refused once the challenge is locked.
    assert (await second_step(client, challenge, code_now(secret, clock))).status_code == 429


async def test_disable_needs_password_and_a_code(
    client: httpx.AsyncClient, accounts_app: FastAPI, session: AsyncSession, clock: Clock
) -> None:
    await signed_in(client)
    secret, codes = await enable_2fa(client, clock)
    clock.advance()

    async def disable(password: str, code: str) -> httpx.Response:
        return await client.post(
            "/api/v1/auth/mfa/disable",
            json={"password": password, "code": code},
            headers=csrf(client),
        )

    assert (await disable("not my password at all", code_now(secret, clock))).status_code == 403
    assert (await disable(PASSWORD, "000000")).status_code == 400
    ok = await disable(PASSWORD, codes[3])  # a recovery code works too
    assert ok.status_code == 200
    assert ok.json() == {"enabled": False, "pending": False, "recovery_codes_left": 0}
    assert (await session.execute(select(MfaTotp))).first() is None
    assert (await session.execute(select(MfaRecoveryCode))).first() is None
    assert mails(accounts_app).sent[-1].subject == "Two-factor sign-in is off"
    await logout(client)
    assert (await login(client)).json()["mfa_required"] is False


async def test_new_recovery_codes_replace_the_old_ones(
    client: httpx.AsyncClient, clock: Clock
) -> None:
    await signed_in(client)
    secret, old = await enable_2fa(client, clock)
    clock.advance()
    resp = await client.post(
        "/api/v1/auth/mfa/recovery-codes",
        json={"password": PASSWORD, "code": code_now(secret, clock)},
        headers=csrf(client),
    )
    assert resp.status_code == 200
    new = resp.json()["recovery_codes"]
    assert len(new) == 10
    assert not set(new) & set(old)
    await logout(client)
    challenge = (await login(client)).json()["mfa_token"]
    assert (await second_step(client, challenge, old[0])).status_code == 401
    assert (await second_step(client, challenge, new[0])).status_code == 200


async def test_mfa_settings_need_csrf_with_cookie_auth(
    client: httpx.AsyncClient, clock: Clock
) -> None:
    await signed_in(client)
    resp = await client.post("/api/v1/auth/mfa/setup", json={"password": PASSWORD})
    assert resp.status_code == 403


async def test_rotation_rewraps_totp_secrets(
    client: httpx.AsyncClient, accounts_app: FastAPI, session: AsyncSession, clock: Clock
) -> None:
    from app.scripts.rotate_email_keys import rotate_mfa_keys

    await signed_in(client)
    secret, _ = await enable_2fa(client, clock)
    old: EnvKeyProvider = accounts_app.state.keys
    rotated = EnvKeyProvider({1: old.master_key(1), 2: b"\x09" * 32}, current_version=2)
    assert await rotate_mfa_keys(session, rotated) == 1
    assert await rotate_mfa_keys(session, rotated) == 0
    # Readable with only the new key.
    accounts_app.state.keys = EnvKeyProvider({2: b"\x09" * 32}, current_version=2)
    await logout(client)
    challenge = (await login(client)).json()["mfa_token"]
    clock.advance()
    assert (await second_step(client, challenge, code_now(secret, clock))).status_code == 200
