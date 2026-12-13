"""Two-factor sign-in settings for the signed-in account (accounts mode; 404 in dev_local).

The second login step itself is `POST /auth/login/mfa` (in `auth.py`).
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request

from app.api.v1.auth import account_errors
from app.auth.dependencies import (
    AccountServiceDep,
    CurrentUserDep,
    enforce_limit,
    require_accounts_mode,
)
from app.schemas.auth import (
    MfaCodeRequest,
    MfaPasswordCodeRequest,
    MfaSetupRequest,
    MfaSetupResponse,
    MfaStatusResponse,
    RecoveryCodesResponse,
)
from app.services import rate_limit as limits
from app.services.mfa import MfaStatus

router = APIRouter(prefix="/auth/mfa", tags=["auth"], dependencies=[Depends(require_accounts_mode)])


def _status(status: MfaStatus) -> MfaStatusResponse:
    return MfaStatusResponse(
        enabled=status.enabled,
        pending=status.pending,
        recovery_codes_left=status.recovery_codes_left,
    )


@router.get("", operation_id="getMfaStatus")
async def get_status(user: CurrentUserDep, accounts: AccountServiceDep) -> MfaStatusResponse:
    return _status(await accounts.mfa.status(user.id))


@router.post("/setup", operation_id="startMfaSetup")
async def start_setup(
    body: MfaSetupRequest, request: Request, user: CurrentUserDep, accounts: AccountServiceDep
) -> MfaSetupResponse:
    """Start setup with your password. Returns the key once, as a QR-code URI and as text."""
    await enforce_limit(request, limits.MFA_PER_ACCOUNT, str(user.id))
    with account_errors():
        setup = await accounts.mfa.begin_setup(user.id, body.password)
    return MfaSetupResponse(otpauth_uri=setup.otpauth_uri, secret=setup.secret)


@router.post("/confirm", operation_id="confirmMfaSetup")
async def confirm_setup(
    body: MfaCodeRequest, request: Request, user: CurrentUserDep, accounts: AccountServiceDep
) -> RecoveryCodesResponse:
    """Turn 2FA on with the first code from your app. Returns recovery codes (shown once)."""
    await enforce_limit(request, limits.MFA_PER_ACCOUNT, str(user.id))
    with account_errors():
        codes = await accounts.mfa.confirm_setup(user.id, body.code)
    return RecoveryCodesResponse(recovery_codes=codes)


@router.post("/disable", operation_id="disableMfa")
async def disable(
    body: MfaPasswordCodeRequest,
    request: Request,
    user: CurrentUserDep,
    accounts: AccountServiceDep,
) -> MfaStatusResponse:
    """Turn 2FA off. Needs your password and a code (or a recovery code)."""
    await enforce_limit(request, limits.MFA_PER_ACCOUNT, str(user.id))
    with account_errors():
        await accounts.mfa.disable(user.id, body.password, body.code)
    return _status(await accounts.mfa.status(user.id))


@router.post("/recovery-codes", operation_id="regenerateRecoveryCodes")
async def regenerate_recovery_codes(
    body: MfaPasswordCodeRequest,
    request: Request,
    user: CurrentUserDep,
    accounts: AccountServiceDep,
) -> RecoveryCodesResponse:
    """Replace your recovery codes. The old ones stop working."""
    await enforce_limit(request, limits.MFA_PER_ACCOUNT, str(user.id))
    with account_errors():
        codes = await accounts.mfa.regenerate_recovery_codes(user.id, body.password, body.code)
    return RecoveryCodesResponse(recovery_codes=codes)
