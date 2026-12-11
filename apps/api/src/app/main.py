"""Application factory.

Run in dev:  uvicorn app.main:create_app --factory --reload
Nothing connects to Postgres or Redis at construction time (engines/clients are lazy),
so `create_app()` is also safe for OpenAPI export and tests.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from redis.asyncio import Redis

from app import __version__
from app.api.v1 import api_router
from app.auth.factory import build_auth_provider
from app.config import Settings, get_settings
from app.db.engine import make_engine, make_sessionmaker
from app.errors import install_error_handlers
from app.logging_config import configure_logging
from app.middleware import BodySizeLimitMiddleware, SecurityHeadersMiddleware
from app.services.health import HealthChecker, database_check, redis_check

API_PREFIX = "/api/v1"


@asynccontextmanager
async def _lifespan(app: FastAPI) -> AsyncIterator[None]:
    yield
    await app.state.redis.aclose()
    await app.state.engine.dispose()


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    configure_logging(settings)
    # Raises at startup if AUTH_MODE=dev_local in staging/production.
    auth_provider = build_auth_provider(settings)

    docs_enabled = settings.app_env in ("development", "test")
    app = FastAPI(
        title="Rewards Planner API",
        version=__version__,
        lifespan=_lifespan,
        docs_url="/docs" if docs_enabled else None,
        redoc_url=None,
        openapi_url="/openapi.json" if docs_enabled else None,
    )

    engine = make_engine(settings.database_url)
    redis = Redis.from_url(settings.redis_url)
    app.state.settings = settings
    app.state.auth_provider = auth_provider
    app.state.engine = engine
    app.state.sessionmaker = make_sessionmaker(engine)
    app.state.redis = redis
    app.state.health_checker = HealthChecker(
        {"database": database_check(engine), "redis": redis_check(redis)}
    )

    install_error_handlers(app)
    # Middleware order: the last added runs first (outermost).
    app.add_middleware(BodySizeLimitMiddleware, max_bytes=settings.max_request_bytes)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["Authorization", "Content-Type", "X-CSRF-Token"],
        max_age=600,
    )
    app.add_middleware(SecurityHeadersMiddleware, hsts=settings.app_env == "production")

    app.include_router(api_router, prefix=API_PREFIX)
    return app
