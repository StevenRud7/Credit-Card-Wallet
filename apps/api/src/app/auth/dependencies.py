"""FastAPI dependencies for authentication."""

from __future__ import annotations

from typing import Annotated, cast

from fastapi import Depends, Request

from app.auth.base import AuthProvider, CurrentUser
from app.db.session import DbSession
from app.errors import ProblemError


def get_auth_provider(request: Request) -> AuthProvider:
    return cast(AuthProvider, request.app.state.auth_provider)


async def get_current_user(
    request: Request,
    session: DbSession,
    provider: Annotated[AuthProvider, Depends(get_auth_provider)],
) -> CurrentUser:
    user = await provider.authenticate(request, session)
    if user is None:
        raise ProblemError(401, "Authentication required.", headers={"WWW-Authenticate": "Bearer"})
    return user


async def require_admin(user: Annotated[CurrentUser, Depends(get_current_user)]) -> CurrentUser:
    if not user.is_admin:
        # 404 rather than 403: don't reveal that admin endpoints exist.
        raise ProblemError(404)
    return user


CurrentUserDep = Annotated[CurrentUser, Depends(get_current_user)]
AdminUserDep = Annotated[CurrentUser, Depends(require_admin)]
