"""Recurring bills and subscriptions (PROJECT_BRIEF.md 4.1, 11)."""

from __future__ import annotations

from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, status

from app.api.v1.catalog import _num
from app.api.v1.spending import spending_errors
from app.auth.dependencies import CurrentUserDep
from app.db.session import DbSession
from app.models.enums import RecurringFrequency
from app.schemas.catalog import CategoryRef
from app.schemas.recurring import (
    BillAdvice,
    RecurringIn,
    RecurringOut,
    RecurringResponse,
    RecurringUpdate,
)
from app.schemas.spending import CardRef, MerchantRef
from app.services import schedule
from app.services.recurring import RecurringRow, RecurringService
from app.services.wallet import WalletService

router = APIRouter(prefix="/recurring", tags=["recurring"])


def _out(row: RecurringRow, cards_by_id: dict[str, CardRef]) -> RecurringOut:
    bill, advice = row.bill, row.advice
    card = (
        CardRef(
            id=row.user_card.id,
            name=row.card.name,
            nickname=row.user_card.nickname,
            color=row.card.color,
        )
        if row.user_card and row.card
        else None
    )
    return RecurringOut(
        id=bill.id,
        merchant_text=bill.merchant_text,
        merchant=MerchantRef(slug=row.merchant.slug, name=row.merchant.name)
        if row.merchant
        else None,
        category=CategoryRef(slug=row.category.slug, name=row.category.name),
        amount_cents=bill.amount_cents,
        frequency=bill.frequency.value,
        first_charge_on=bill.anchor_date,
        next_charge_on=bill.next_run_on,
        active=bill.active,
        card=card,
        advice=(
            BillAdvice(
                better_card=cards_by_id[advice.better_user_card_id],
                current_cents_per_dollar=_num(
                    advice.current_cents_per_dollar.quantize(Decimal("0.01"))
                ),
                better_cents_per_dollar=_num(
                    advice.better_cents_per_dollar.quantize(Decimal("0.01"))
                ),
                yearly_gain_cents=advice.yearly_gain_cents,
                reason=advice.reason,
            )
            if advice and advice.better_user_card_id in cards_by_id
            else None
        ),
    )


async def _cards(service: RecurringService) -> dict[str, CardRef]:
    rows = await WalletService(service.session, service.user_id).list_cards(await service.today())
    return {
        str(r.user_card.id): CardRef(
            id=r.user_card.id, name=r.card.name, nickname=r.user_card.nickname, color=r.card.color
        )
        for r in rows
    }


def _monthly(rows: list[RecurringRow]) -> int:
    total = Decimal(0)
    for r in rows:
        if r.bill.active:
            total += (
                Decimal(r.bill.amount_cents)
                * schedule.PER_YEAR[RecurringFrequency(r.bill.frequency)]
                / 12
            )
    return int(total.to_integral_value())


def _changes(body: RecurringIn | RecurringUpdate, *, partial: bool) -> dict[str, object]:
    data = body.model_dump(exclude_unset=partial)
    if "first_charge_on" in data:
        data["anchor_date"] = data.pop("first_charge_on")
    return data


@router.get("", operation_id="listRecurring")
async def list_recurring(user: CurrentUserDep, session: DbSession) -> RecurringResponse:
    """Your recurring bills with next charge dates and better-card advice."""
    service = RecurringService(session, user.id)
    rows = await service.list_bills()
    cards = await _cards(service)
    return RecurringResponse(
        bills=[_out(r, cards) for r in rows], monthly_total_cents=_monthly(rows)
    )


@router.post("", operation_id="addRecurring", status_code=status.HTTP_201_CREATED)
async def add_recurring(
    body: RecurringIn, user: CurrentUserDep, session: DbSession
) -> RecurringOut:
    service = RecurringService(session, user.id)
    with spending_errors():
        row = await service.add(_changes(body, partial=False))
    return _out(row, await _cards(service))


@router.patch("/{bill_id}", operation_id="updateRecurring")
async def update_recurring(
    bill_id: UUID, body: RecurringUpdate, user: CurrentUserDep, session: DbSession
) -> RecurringOut:
    service = RecurringService(session, user.id)
    with spending_errors():
        row = await service.update(bill_id, _changes(body, partial=True))
    return _out(row, await _cards(service))


@router.delete("/{bill_id}", operation_id="deleteRecurring", status_code=status.HTTP_204_NO_CONTENT)
async def delete_recurring(bill_id: UUID, user: CurrentUserDep, session: DbSession) -> None:
    """Stop and remove a bill. Charges already logged stay in your transactions."""
    with spending_errors():
        await RecurringService(session, user.id).remove(bill_id)
