"""Version 1 API router (mounted at /api/v1).

Planned routers (PROJECT_BRIEF.md Section 11) are added as their phases land:
auth, me, catalog, wallet, transactions, recurring, rewards, recommendations,
planner, household, merchants, reports, admin.
"""

from fastapi import APIRouter

from app.api.v1 import health, meta

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(meta.router)
