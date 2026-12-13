"""Accounts-mode auth endpoints (PROJECT_BRIEF.md 10.1, 11). 404 in dev_local mode."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime

from fastapi import APIRouter, Depends, Request, Response, status

from app.auth.accounts import SESSION_COOKIE, SESSION_COOKIE_SECURE, extract_token
from app.auth.csrf import CSRF_COOKIE
from app.auth.dependencies import (
    AccountServiceDep,
    CurrentUserDep,
    SettingsDep,
    client_identifier,
    enforce_limit,
    require_accounts_mode,
)
from app.config import Settings
from app.errors import ProblemError
from app.models import User
from app.models.enums import SessionClientKind
from app.schemas.auth import (
    AcceptedResponse,
    LoginRequest,
    LoginResponse,
    MfaLoginRequest,
    PasswordResetRequest,
    RegisterRequest,
    ResetPasswordRequest,
    SessionResponse,
    SessionUser,
    TokenRequest,
)
from app.security.tokens import generate_token, hash_token
from app.services import rate_limit as limits
from app.services.accounts import AccountError, MfaChallenge, NewSession
from app.services.mfa import MfaError

router = APIRouter(prefix="/auth", tags=["auth"], dependencies=[Depends(require_accounts_mode)])

CHECK_EMAIL = "If that email can be used, we've sent a message to it. Check your inbox."


@contextmanager
def account_errors() -> Iterator[None]:
    try:
        yield
    except (AccountError, MfaError) as exc:
        raise ProblemError(exc.status, exc.detail, **exc.extensions) from exc


def session_user(user: User) -> SessionUser:
    return SessionUser(
        id=user.id,
        display_name=user.display_name,
        email_verified=user.email_verified_at is not None,
        is_admin=user.is_admin,
    )


def _cookie_name(settings: Settings) -> str:
    return SESSION_COOKIE_SECURE if settings.is_production_like else SESSION_COOKIE


def set_session_cookies(
    response: Response, settings: Settings, token: str, expires_at: datetime
) -> None:
    secure = settings.is_production_like
    max_age = settings.session_ttl_days * 86400
    response.set_cookie(
        _cookie_name(settings),
        token,
        max_age=max_age,
        expires=expires_at,
        path="/",
        secure=secure,
        httponly=True,
        samesite="lax",
    )
    # Readable by the web app, echoed in X-CSRF-Token (double-submit).
    response.set_cookie(
        CSRF_COOKIE,
        generate_token(),
        max_age=max_age,
        path="/",
        secure=secure,
        httponly=False,
        samesite="lax",
    )


def clear_session_cookies(response: Response, settings: Settings) -> None:
    for name in (_cookie_name(settings), CSRF_COOKIE):
        response.delete_cookie(name, path="/", secure=settings.is_production_like)


@router.post(
    "/register",
    operation_id="register",
    status_code=status.HTTP_202_ACCEPTED,
)
async def register(
    body: RegisterRequest, request: Request, accounts: AccountServiceDep
) -> AcceptedResponse:
    """Create an account. The answer is the same whether or not the email is registered."""
    await enforce_limit(request, limits.REGISTER_PER_CLIENT, client_identifier(request))
    with account_errors():
        await accounts.register(body.email, body.password, body.display_name, body.timezone)
    return AcceptedResponse(detail=CHECK_EMAIL)


@router.post("/verify-email", operation_id="verifyEmail")
async def verify_email(
    body: TokenRequest, request: Request, accounts: AccountServiceDep
) -> AcceptedResponse:
    await enforce_limit(request, limits.VERIFY_PER_CLIENT, client_identifier(request))
    with account_errors():
        await accounts.verify_email(body.token)
    return AcceptedResponse(detail="Your email is confirmed.")


@router.post(
    "/resend-verification",
    operation_id="resendVerification",
    status_code=status.HTTP_202_ACCEPTED,
)
async def resend_verification(
    request: Request, user: CurrentUserDep, accounts: AccountServiceDep
) -> AcceptedResponse:
    await enforce_limit(request, limits.VERIFY_PER_CLIENT, str(user.id))
    await accounts.resend_verification(user.id)
    return AcceptedResponse(detail=CHECK_EMAIL)


@router.post("/login", operation_id="login")
async def login(
    body: LoginRequest,
    request: Request,
    response: Response,
    accounts: AccountServiceDep,
    settings: SettingsDep,
) -> LoginResponse:
    await enforce_limit(request, limits.LOGIN_PER_CLIENT, client_identifier(request))
    await enforce_limit(request, limits.LOGIN_PER_ACCOUNT, accounts.blind_index(body.email))
    kind = SessionClientKind(body.client)
    with account_errors():
        result = await accounts.login(
            body.email,
            body.password,
            kind,
            request.headers.get("user-agent"),
            extract_token(request),
        )
    if isinstance(result, MfaChallenge):
        return LoginResponse(
            mfa_required=True, mfa_token=result.mfa_token, expires_at=result.expires_at
        )
    return _signed_in(response, settings, kind, result)


def _signed_in(
    response: Response, settings: Settings, kind: SessionClientKind, new: NewSession
) -> LoginResponse:
    if kind is SessionClientKind.WEB:
        set_session_cookies(response, settings, new.token, new.expires_at)
        return LoginResponse(user=session_user(new.user), expires_at=new.expires_at)
    return LoginResponse(user=session_user(new.user), expires_at=new.expires_at, token=new.token)


@router.post("/login/mfa", operation_id="loginMfa")
async def login_mfa(
    body: MfaLoginRequest,
    request: Request,
    response: Response,
    accounts: AccountServiceDep,
    settings: SettingsDep,
) -> LoginResponse:
    """Second sign-in step: a code from the authenticator app (or a recovery code)."""
    await enforce_limit(request, limits.MFA_PER_CLIENT, client_identifier(request))
    await enforce_limit(request, limits.MFA_PER_CHALLENGE, hash_token(body.mfa_token))
    kind = SessionClientKind(body.client)
    with account_errors():
        user_id = await accounts.pending_mfa_user(body.mfa_token)
        await enforce_limit(request, limits.MFA_PER_ACCOUNT, str(user_id))
        new = await accounts.complete_mfa_login(
            body.mfa_token,
            body.code,
            kind,
            request.headers.get("user-agent"),
            extract_token(request),
        )
    return _signed_in(response, settings, kind, new)


@router.post("/logout", operation_id="logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(
    request: Request,
    response: Response,
    user: CurrentUserDep,
    accounts: AccountServiceDep,
    settings: SettingsDep,
) -> None:
    token = extract_token(request)
    if token:
        await accounts.logout(user.id, token)
    clear_session_cookies(response, settings)


@router.post("/logout-all", operation_id="logoutAll", status_code=status.HTTP_204_NO_CONTENT)
async def logout_all(
    response: Response, user: CurrentUserDep, accounts: AccountServiceDep, settings: SettingsDep
) -> None:
    """Sign out of every device, including this one."""
    await accounts.logout_all(user.id)
    clear_session_cookies(response, settings)


@router.post(
    "/request-password-reset",
    operation_id="requestPasswordReset",
    status_code=status.HTTP_202_ACCEPTED,
)
async def request_password_reset(
    body: PasswordResetRequest, request: Request, accounts: AccountServiceDep
) -> AcceptedResponse:
    """Send a reset link. The answer is the same whether or not the email is registered."""
    await enforce_limit(request, limits.RESET_PER_CLIENT, client_identifier(request))
    await enforce_limit(request, limits.RESET_PER_ACCOUNT, accounts.blind_index(body.email))
    await accounts.request_password_reset(body.email)
    return AcceptedResponse(detail=CHECK_EMAIL)


@router.post("/reset-password", operation_id="resetPassword")
async def reset_password(
    body: ResetPasswordRequest,
    request: Request,
    response: Response,
    accounts: AccountServiceDep,
    settings: SettingsDep,
) -> AcceptedResponse:
    """Set a new password from an emailed link. Signs out every device."""
    await enforce_limit(request, limits.RESET_PER_CLIENT, client_identifier(request))
    with account_errors():
        await accounts.reset_password(body.token, body.password)
    clear_session_cookies(response, settings)
    return AcceptedResponse(detail="Your password was changed. Sign in with the new password.")


@router.get("/session", operation_id="getSession")
async def get_session(
    request: Request, user: CurrentUserDep, accounts: AccountServiceDep
) -> SessionResponse:
    row = await accounts.session.get(User, user.id)
    if row is None:
        raise ProblemError(401, "Authentication required.")
    token = extract_token(request)
    expires_at = await accounts.session_expiry(token) if token else None
    return SessionResponse(user=session_user(row), expires_at=expires_at)
