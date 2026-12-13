"""The signed-in user's own profile, data export and account deletion (both auth modes)."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Response, status
from fastapi.responses import JSONResponse

from app.api.v1.auth import account_errors, clear_session_cookies
from app.api.v1.catalog import _num
from app.auth.dependencies import (
    AccountServiceDep,
    CurrentUserDep,
    SettingsDep,
    get_keys,
)
from app.db.session import DbSession
from app.errors import ProblemError
from app.models.enums import Theme as ThemeEnum
from app.schemas.auth import (
    DeleteAccountRequest,
    MeResponse,
    MeUpdate,
    ProgramValuation,
    ValuationsResponse,
    ValuationsUpdate,
)
from app.security.keys import KeyProvider
from app.services.accounts import check_timezone
from app.services.profile import Profile, export_user_data, load_profile
from app.services.valuations import ValuationRow, ValuationService
from app.services.wallet import WalletError

router = APIRouter(prefix="/me", tags=["me"])
KeysDep = Annotated[KeyProvider | None, Depends(get_keys)]


async def _profile(session: DbSession, user_id: Any, keys: KeyProvider | None) -> Profile:
    profile = await load_profile(session, user_id, keys)
    if profile is None:
        raise ProblemError(404)
    return profile


def _me(profile: Profile, settings: SettingsDep) -> MeResponse:
    user = profile.user
    return MeResponse(
        id=user.id,
        display_name=user.display_name,
        timezone=user.timezone,
        email=profile.email,
        email_verified=user.email_verified_at is not None,
        is_admin=user.is_admin,
        auth_mode=settings.auth_mode,
        created_at=user.created_at,
        theme=profile.settings.theme.value,
    )


@router.get("", operation_id="getMe")
async def get_me(
    user: CurrentUserDep, session: DbSession, keys: KeysDep, settings: SettingsDep
) -> MeResponse:
    return _me(await _profile(session, user.id, keys), settings)


@router.patch("", operation_id="updateMe")
async def update_me(
    body: MeUpdate,
    user: CurrentUserDep,
    session: DbSession,
    keys: KeysDep,
    settings: SettingsDep,
) -> MeResponse:
    profile = await _profile(session, user.id, keys)
    with account_errors():
        if body.timezone is not None:
            profile.user.timezone = check_timezone(body.timezone)
    if body.display_name is not None:
        profile.user.display_name = body.display_name.strip()
    if body.theme is not None:
        profile.settings.theme = ThemeEnum(body.theme)
    await session.commit()
    return _me(profile, settings)


@router.get(
    "/export",
    operation_id="exportMe",
    responses={200: {"description": "All of your data as JSON (downloads as a file)."}},
)
async def export_me(user: CurrentUserDep, session: DbSession, keys: KeysDep) -> JSONResponse:
    data = await export_user_data(session, await _profile(session, user.id, keys))
    stamp = datetime.now(UTC).strftime("%Y%m%d")
    return JSONResponse(
        data,
        headers={
            "Content-Disposition": f'attachment; filename="rewards-planner-export-{stamp}.json"',
            "Cache-Control": "no-store",
        },
    )


@router.delete("", operation_id="deleteMe", status_code=status.HTTP_204_NO_CONTENT)
async def delete_me(
    body: DeleteAccountRequest,
    response: Response,
    user: CurrentUserDep,
    accounts: AccountServiceDep,
    settings: SettingsDep,
) -> None:
    """Delete your account and all of its data immediately. Requires your password."""
    if user.is_dev_local or settings.auth_mode != "accounts":
        raise ProblemError(409, "The local development user can't be deleted.")
    with account_errors():
        await accounts.delete_account(user.id, body.password)
    clear_session_cookies(response, settings)


def _valuations(rows: list[ValuationRow]) -> ValuationsResponse:
    return ValuationsResponse(
        programs=[
            ProgramValuation(
                slug=r.program.slug,
                name=r.program.name,
                kind=r.program.kind.value,
                default_cpp=_num(r.program.default_cpp),
                default_source=r.program.cpp_source,
                override_cpp=_num(r.override) if r.override is not None else None,
                effective_cpp=_num(r.effective),
            )
            for r in rows
        ]
    )


@router.get("/valuations", operation_id="getValuations")
async def get_valuations(user: CurrentUserDep, session: DbSession) -> ValuationsResponse:
    """Point values per program: our default, your override, and the one we use."""
    return _valuations(await ValuationService(session, user.id).list_values())


@router.put("/valuations", operation_id="setValuations")
async def set_valuations(
    body: ValuationsUpdate, user: CurrentUserDep, session: DbSession
) -> ValuationsResponse:
    """Set (or clear with null) your own cents-per-point values."""
    try:
        rows = await ValuationService(session, user.id).set_values(body.overrides)
    except WalletError as exc:
        raise ProblemError(exc.status, exc.detail) from exc
    return _valuations(rows)
