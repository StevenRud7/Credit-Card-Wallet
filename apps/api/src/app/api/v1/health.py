from __future__ import annotations

from typing import Annotated, cast

from fastapi import APIRouter, Depends, Request

from app import __version__
from app.config import Settings
from app.schemas.meta import HealthResponse
from app.services.health import HealthChecker

router = APIRouter(tags=["health"])


def get_health_checker(request: Request) -> HealthChecker:
    return cast(HealthChecker, request.app.state.health_checker)


@router.get("/health", operation_id="getHealth")
async def health(
    request: Request, checker: Annotated[HealthChecker, Depends(get_health_checker)]
) -> HealthResponse:
    settings = cast(Settings, request.app.state.settings)
    results = await checker.run()
    return HealthResponse(
        status="ok" if all(results.values()) else "degraded",
        version=__version__,
        app_env=settings.app_env,
        auth_mode=settings.auth_mode,
        checks={name: "ok" if ok else "error" for name, ok in results.items()},
    )
