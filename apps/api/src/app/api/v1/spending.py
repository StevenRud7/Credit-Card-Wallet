"""Spending: transactions and quick-add (PROJECT_BRIEF.md 4.1, 11)."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query, status

from app.auth.dependencies import CurrentUserDep
from app.db.session import DbSession
from app.errors import ProblemError
from app.schemas.catalog import CategoryRef
from app.schemas.spending import (
    CardRef,
    MerchantRef,
    QuickAddIn,
    QuickAddOut,
    QuickAddResponse,
    TransactionIn,
    TransactionOut,
    TransactionQuery,
    TransactionsResponse,
    TransactionUpdate,
)
from app.services.spending import (
    CardInfo,
    QuickAddRow,
    SpendingError,
    SpendingService,
    TxFilters,
    TxRow,
)

router = APIRouter(tags=["spending"])


@contextmanager
def spending_errors() -> Iterator[None]:
    try:
        yield
    except SpendingError as exc:
        raise ProblemError(exc.status, exc.detail) from exc


def _card(info: CardInfo | None) -> CardRef | None:
    if info is None:
        return None
    return CardRef(
        id=info.user_card.id,
        name=info.card.name,
        nickname=info.user_card.nickname,
        color=info.card.color,
    )


def _tx(row: TxRow) -> TransactionOut:
    tx = row.tx
    return TransactionOut(
        id=tx.id,
        occurred_on=tx.occurred_on,
        kind="refund" if tx.amount_cents < 0 else "purchase",
        amount_cents=abs(tx.amount_cents),
        merchant_text=tx.merchant_text,
        merchant=MerchantRef(slug=row.merchant.slug, name=row.merchant.name)
        if row.merchant
        else None,
        category=CategoryRef(slug=row.category.slug, name=row.category.name),
        category_source=tx.category_source.value,
        card=_card(row.card),
        source=tx.source.value,
        via_portal=tx.via_portal,
        paid_with_apple_pay=tx.paid_with_apple_pay,
        note=tx.note,
    )


def _quick(row: QuickAddRow) -> QuickAddOut:
    return QuickAddOut(
        id=row.preset_id,
        merchant_text=row.merchant_text,
        merchant=MerchantRef(slug=row.merchant.slug, name=row.merchant.name)
        if row.merchant
        else None,
        category=CategoryRef(slug=row.category.slug, name=row.category.name),
        card=_card(row.card),
        default_amount_cents=row.default_amount_cents,
        suggested=row.suggested,
    )


@router.get("/transactions", operation_id="listTransactions")
async def list_transactions(
    user: CurrentUserDep, session: DbSession, params: Annotated[TransactionQuery, Query()]
) -> TransactionsResponse:
    """Your spending, newest first, with totals for the whole filtered set."""
    page = await SpendingService(session, user.id).list_page(
        TxFilters(
            date_from=params.date_from,
            date_to=params.date_to,
            user_card_id=params.user_card_id,
            category=params.category,
            query=params.q,
            limit=params.limit,
            offset=params.offset,
        )
    )
    return TransactionsResponse(
        transactions=[_tx(r) for r in page.rows],
        total_count=page.total_count,
        purchases_cents=page.purchases_cents,
        refunds_cents=page.refunds_cents,
    )


@router.post("/transactions", operation_id="addTransaction", status_code=status.HTTP_201_CREATED)
async def add_transaction(
    body: TransactionIn, user: CurrentUserDep, session: DbSession
) -> TransactionOut:
    with spending_errors():
        return _tx(await SpendingService(session, user.id).add(body.model_dump()))


@router.patch("/transactions/{transaction_id}", operation_id="updateTransaction")
async def update_transaction(
    transaction_id: UUID, body: TransactionUpdate, user: CurrentUserDep, session: DbSession
) -> TransactionOut:
    with spending_errors():
        row = await SpendingService(session, user.id).update(
            transaction_id, body.model_dump(exclude_unset=True)
        )
    return _tx(row)


@router.delete(
    "/transactions/{transaction_id}",
    operation_id="deleteTransaction",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_transaction(
    transaction_id: UUID, user: CurrentUserDep, session: DbSession
) -> None:
    with spending_errors():
        await SpendingService(session, user.id).remove(transaction_id)


@router.get("/quick-add", operation_id="listQuickAdd")
async def list_quick_add(user: CurrentUserDep, session: DbSession) -> QuickAddResponse:
    """Saved quick-add buttons, then suggestions from your most frequent recent merchants."""
    return QuickAddResponse(
        presets=[_quick(r) for r in await SpendingService(session, user.id).quick_add()]
    )


@router.post("/quick-add", operation_id="saveQuickAdd", status_code=status.HTTP_201_CREATED)
async def save_quick_add(
    body: QuickAddIn, user: CurrentUserDep, session: DbSession
) -> QuickAddResponse:
    service = SpendingService(session, user.id)
    with spending_errors():
        await service.save_quick_add(body.model_dump())
    return QuickAddResponse(presets=[_quick(r) for r in await service.quick_add()])


@router.delete(
    "/quick-add/{preset_id}", operation_id="deleteQuickAdd", status_code=status.HTTP_204_NO_CONTENT
)
async def delete_quick_add(preset_id: UUID, user: CurrentUserDep, session: DbSession) -> None:
    with spending_errors():
        await SpendingService(session, user.id).delete_quick_add(preset_id)
