from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

CheckStatus = Literal["ok", "error"]


class HealthResponse(BaseModel):
    status: Literal["ok", "degraded"]
    version: str
    app_env: str
    auth_mode: Literal["dev_local", "accounts"]
    checks: dict[str, CheckStatus] = Field(
        description="Dependency checks, e.g. {'database': 'ok', 'redis': 'ok'}."
    )


class Attribution(BaseModel):
    slug: str
    upstream_name: str
    repo_url: str
    copyright_holder: str | None
    license: str
    license_url: str | None
    commit_sha: str | None
    what_was_used: str
    modified: bool
    notes: str | None


class AttributionsResponse(BaseModel):
    attributions: list[Attribution]
    disclaimer: str


class DisclaimersResponse(BaseModel):
    not_financial_advice: str
    verify_with_issuer: str
    last_verified_label: str
    data_may_differ: str
    no_affiliation: str
