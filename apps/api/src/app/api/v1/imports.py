"""CSV import of normalized rows: preview, commit, history and undo (PROJECT_BRIEF.md 4.1)."""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, status

from app.api.v1.spending import _card
from app.auth.dependencies import CurrentUserDep
from app.db.session import DbSession
from app.errors import ProblemError
from app.schemas.catalog import CategoryRef
from app.schemas.imports import (
    ImportBatchesResponse,
    ImportBatchOut,
    ImportIn,
    ImportPreviewResponse,
    ImportRowOut,
    ImportUndoResponse,
)
from app.schemas.spending import MerchantRef
from app.services.imports import BatchRow, ImportService, PreviewRow, RowsInvalidError
from app.services.spending import SpendingError

router = APIRouter(prefix="/transactions/import", tags=["spending"])


def _row(r: PreviewRow) -> ImportRowOut:
    return ImportRowOut(
        index=r.index,
        occurred_on=r.occurred_on,
        kind="refund" if r.amount_cents < 0 else "purchase",
        amount_cents=abs(r.amount_cents),
        merchant_text=r.merchant_text,
        merchant=MerchantRef(slug=r.merchant.slug, name=r.merchant.name) if r.merchant else None,
        category=CategoryRef(slug=r.category.slug, name=r.category.name) if r.category else None,
        category_source=r.category_source.value if r.category_source else None,
        card=_card(r.card),
        note=r.note,
        errors=r.errors,
        duplicate="existing"
        if r.duplicate == "existing"
        else ("in_file" if r.duplicate == "in_file" else None),
        duplicate_of_row=r.duplicate_of_row,
    )


def _batch(b: BatchRow) -> ImportBatchOut:
    return ImportBatchOut(
        id=b.batch.id,
        created_at=b.batch.created_at,
        source_label=b.batch.source_label,
        row_count=b.batch.row_count,
        remaining_count=b.remaining,
    )


@router.post("/preview", operation_id="previewImport")
async def preview_import(
    body: ImportIn, user: CurrentUserDep, session: DbSession
) -> ImportPreviewResponse:
    """Check rows without saving: errors to fix, auto-filled categories, likely duplicates."""
    preview = await ImportService(session, user.id).preview([r.model_dump() for r in body.rows])
    return ImportPreviewResponse(
        rows=[_row(r) for r in preview.rows],
        row_count=len(preview.rows),
        error_count=preview.error_count,
        duplicate_count=preview.duplicate_count,
    )


@router.post("", operation_id="importTransactions", status_code=status.HTTP_201_CREATED)
async def import_transactions(
    body: ImportIn, user: CurrentUserDep, session: DbSession
) -> ImportBatchOut:
    """Import the rows as one batch (every row must be valid). Undo removes the batch."""
    try:
        batch = await ImportService(session, user.id).commit(
            [r.model_dump() for r in body.rows], body.source_label
        )
    except RowsInvalidError as exc:
        raise ProblemError(
            exc.status,
            exc.detail,
            rows=[{"index": r.index, "errors": r.errors} for r in exc.rows],
        ) from exc
    return _batch(batch)


@router.get("/batches", operation_id="listImportBatches")
async def list_import_batches(user: CurrentUserDep, session: DbSession) -> ImportBatchesResponse:
    """Your recent imports, newest first."""
    return ImportBatchesResponse(
        batches=[_batch(b) for b in await ImportService(session, user.id).list_batches()]
    )


@router.delete("/batches/{batch_id}", operation_id="undoImport")
async def undo_import(
    batch_id: UUID, user: CurrentUserDep, session: DbSession
) -> ImportUndoResponse:
    """Undo an import: delete the batch and every transaction it created."""
    try:
        removed = await ImportService(session, user.id).undo(batch_id)
    except SpendingError as exc:
        raise ProblemError(exc.status, exc.detail) from exc
    return ImportUndoResponse(removed_count=removed)
