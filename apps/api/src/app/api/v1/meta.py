from __future__ import annotations

from fastapi import APIRouter

from app.content import disclaimers
from app.db.session import DbSession
from app.repositories.meta import AttributionRepository
from app.schemas.meta import Attribution, AttributionsResponse, DisclaimersResponse

router = APIRouter(prefix="/meta", tags=["meta"])


@router.get("/attributions", operation_id="getAttributions")
async def attributions(session: DbSession) -> AttributionsResponse:
    rows = await AttributionRepository(session).list_all()
    return AttributionsResponse(
        attributions=[Attribution.model_validate(row, from_attributes=True) for row in rows],
        disclaimer=disclaimers.DATA_MAY_DIFFER,
    )


@router.get("/disclaimers", operation_id="getDisclaimers")
async def get_disclaimers() -> DisclaimersResponse:
    return DisclaimersResponse(
        not_financial_advice=disclaimers.NOT_FINANCIAL_ADVICE,
        verify_with_issuer=disclaimers.VERIFY_WITH_ISSUER,
        last_verified_label=disclaimers.LAST_VERIFIED_LABEL,
        data_may_differ=disclaimers.DATA_MAY_DIFFER,
        no_affiliation=disclaimers.NO_AFFILIATION,
    )
