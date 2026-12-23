"""Version 1 API router (mounted at /api/v1).

Planned routers (PROJECT_BRIEF.md Section 11) are added as their phases land:
auth, me, catalog, wallet, transactions, recurring, rewards, recommendations,
planner, household, merchants, reports, admin.
"""

from typing import Any

from fastapi import APIRouter

from app.api.v1 import (
    admin,
    auth,
    catalog,
    changelog,
    coverage,
    health,
    household,
    imports,
    me,
    meta,
    mfa,
    planner,
    recommendations,
    recurring,
    reminders,
    reports,
    rewards,
    spending,
    trackers,
    wallet,
)
from app.errors import PROBLEM_JSON, Problem

# Every endpoint may answer with RFC 9457 problem details; declaring it here types the
# error branch of the generated client.
PROBLEM_RESPONSES: dict[int | str, dict[str, Any]] = {
    "default": {
        "description": "Problem details (RFC 9457)",
        "content": {PROBLEM_JSON: {"schema": {"$ref": "#/components/schemas/Problem"}}},
        "model": Problem,
    }
}

api_router = APIRouter(responses=PROBLEM_RESPONSES)
api_router.include_router(health.router)
api_router.include_router(meta.router)
api_router.include_router(catalog.router)
api_router.include_router(auth.router)
api_router.include_router(me.router)
api_router.include_router(wallet.router)
api_router.include_router(imports.router)
api_router.include_router(spending.router)
api_router.include_router(recurring.router)
api_router.include_router(rewards.router)
api_router.include_router(coverage.router)
api_router.include_router(recommendations.router)
api_router.include_router(mfa.router)
api_router.include_router(reports.router)
api_router.include_router(changelog.router)
api_router.include_router(admin.router)
api_router.include_router(planner.router)
api_router.include_router(household.router)
api_router.include_router(trackers.router)
api_router.include_router(reminders.router)
