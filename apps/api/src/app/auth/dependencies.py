"""FastAPI dependencies for authentication and the auth services."""

from __future__ import annotations

from typing import Annotated, cast

from fastapi import Depends, Request

from app.auth.base import AuthProvider, CurrentUser
from app.auth.csrf import csrf_ok
from app.config import Settings
from app.db.session import DbSession
from app.errors import ProblemError
from app.security.keys import KeyProvider
from app.services.accounts import AccountService
from app.services.mailer import Mailer
from app.services.rate_limit import Limit, RateLimiter


def get_auth_provider(request: Request) -> AuthProvider:
    return cast(AuthProvider, request.app.state.auth_provider)


def get_settings_dep(request: Request) -> Settings:
    return cast(Settings, request.app.state.settings)


def get_keys(request: Request) -> KeyProvider | None:
    return cast(KeyProvider | None, request.app.state.keys)


async def get_current_user(
    request: Request,
    session: DbSession,
    provider: Annotated[AuthProvider, Depends(get_auth_provider)],
) -> CurrentUser:
    user = await provider.authenticate(request, session)
    if user is None:
        raise ProblemError(401, "Authentication required.", headers={"WWW-Authenticate": "Bearer"})
    if provider.name == "accounts" and not csrf_ok(request, request.method):
        raise ProblemError(403, "Missing or invalid CSRF token.")
    return user


async def require_admin(user: Annotated[CurrentUser, Depends(get_current_user)]) -> CurrentUser:
    if not user.is_admin:
        # 404 rather than 403: don't reveal that admin endpoints exist.
        raise ProblemError(404)
    return user


def require_accounts_mode(settings: Annotated[Settings, Depends(get_settings_dep)]) -> None:
    """Auth endpoints exist only in accounts mode (404 in dev_local)."""
    if settings.auth_mode != "accounts":
        raise ProblemError(404)


def get_account_service(
    request: Request,
    session: DbSession,
    settings: Annotated[Settings, Depends(get_settings_dep)],
) -> AccountService:
    keys = get_keys(request)
    if keys is None:
        raise ProblemError(503, "Accounts are not configured.")
    return AccountService(session, settings, keys, cast(Mailer, request.app.state.mailer))


def client_identifier(request: Request) -> str:
    """Rate-limit key for the caller's network address (hashed before storage)."""
    return request.client.host if request.client else "unknown"


async def enforce_limit(request: Request, limit: Limit, identifier: bytes | str) -> None:
    limiter = cast(RateLimiter, request.app.state.rate_limiter)
    result = await limiter.hit(limit, identifier)
    if not result.allowed:
        raise ProblemError(
            429,
            "Too many attempts. Try again later.",
            headers={"Retry-After": str(result.retry_after_seconds)},
        )


CurrentUserDep = Annotated[CurrentUser, Depends(get_current_user)]
AdminUserDep = Annotated[CurrentUser, Depends(require_admin)]
AccountServiceDep = Annotated[AccountService, Depends(get_account_service)]
SettingsDep = Annotated[Settings, Depends(get_settings_dep)]
