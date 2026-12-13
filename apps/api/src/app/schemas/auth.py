from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

ClientKind = Literal["web", "mobile"]
Theme = Literal["system", "light", "dark"]


class RegisterRequest(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=1024)
    display_name: str = Field(min_length=1, max_length=100)
    timezone: str = Field(default="UTC", max_length=64)


class LoginRequest(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=1024)
    client: ClientKind = Field(
        default="web",
        description="'web' sets an HttpOnly session cookie; 'mobile' returns a bearer token.",
    )


class TokenRequest(BaseModel):
    token: str = Field(min_length=20, max_length=200)


class PasswordResetRequest(BaseModel):
    email: str = Field(max_length=254)


class ResetPasswordRequest(BaseModel):
    token: str = Field(min_length=20, max_length=200)
    password: str = Field(max_length=1024)


class AcceptedResponse(BaseModel):
    detail: str


class SessionUser(BaseModel):
    id: UUID
    display_name: str
    email_verified: bool
    is_admin: bool


class LoginResponse(BaseModel):
    """Either a session (`mfa_required` false) or a two-factor challenge.

    With 2FA on, the password step answers `mfa_required: true` plus `mfa_token` (valid
    5 minutes) and no session; `POST /auth/login/mfa` with a code finishes the sign-in.
    """

    mfa_required: bool = False
    mfa_token: str | None = Field(
        default=None, description="Only when mfa_required: send it with the code."
    )
    user: SessionUser | None = Field(default=None, description="Set once signed in.")
    expires_at: datetime = Field(
        description="When the session (or, with mfa_required, the challenge) expires."
    )
    token: str | None = Field(
        default=None, description="Bearer token, only for client='mobile'. Store it securely."
    )


class MfaLoginRequest(BaseModel):
    mfa_token: str = Field(min_length=20, max_length=200)
    code: str = Field(
        min_length=6,
        max_length=32,
        description="A 6-digit code from the authenticator app, or a recovery code.",
    )
    client: ClientKind = "web"


class MfaStatusResponse(BaseModel):
    enabled: bool
    pending: bool = Field(description="Setup started but not confirmed with a code yet.")
    recovery_codes_left: int


class MfaSetupRequest(BaseModel):
    password: str = Field(max_length=1024)


class MfaSetupResponse(BaseModel):
    otpauth_uri: str = Field(description="Show as a QR code. Contains the secret: never log it.")
    secret: str = Field(description="The same key for typing in by hand.")


class MfaCodeRequest(BaseModel):
    code: str = Field(min_length=6, max_length=32)


class MfaPasswordCodeRequest(BaseModel):
    password: str = Field(max_length=1024)
    code: str = Field(
        min_length=6,
        max_length=32,
        description="A 6-digit code from the authenticator app, or a recovery code.",
    )


class RecoveryCodesResponse(BaseModel):
    recovery_codes: list[str] = Field(
        description="Shown once. Each works one time; store them somewhere safe."
    )


class SessionResponse(BaseModel):
    user: SessionUser
    expires_at: datetime | None


class MeResponse(BaseModel):
    id: UUID
    display_name: str
    timezone: str
    email: str | None = Field(description="Your own email (accounts mode only).")
    email_verified: bool
    is_admin: bool
    auth_mode: Literal["dev_local", "accounts"]
    created_at: datetime
    theme: Theme = Field(description="Saved appearance (applied on every device).")


class MeUpdate(BaseModel):
    display_name: str | None = Field(default=None, min_length=1, max_length=100)
    timezone: str | None = Field(default=None, max_length=64)
    theme: Theme | None = None


class ProgramValuation(BaseModel):
    slug: str
    name: str
    kind: Literal["cash", "points", "miles"]
    default_cpp: str = Field(description="Our default, in cents per point.")
    default_source: str | None = Field(description="Where the default comes from.")
    override_cpp: str | None = Field(description="Your value, if you set one.")
    effective_cpp: str = Field(description="What we use: yours, else the default.")


class ValuationsResponse(BaseModel):
    programs: list[ProgramValuation]


class ValuationsUpdate(BaseModel):
    overrides: dict[str, str | None] = Field(
        description=(
            'Program slug -> cents per point as a string (e.g. "1.7"), or null to use the default.'
        ),
        max_length=50,
    )


class DeleteAccountRequest(BaseModel):
    password: str = Field(max_length=1024)
