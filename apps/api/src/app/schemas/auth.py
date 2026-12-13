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
    user: SessionUser
    expires_at: datetime
    token: str | None = Field(
        default=None, description="Bearer token, only for client='mobile'. Store it securely."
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
