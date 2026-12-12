"""The user's wallet: cards they hold (PROJECT_BRIEF.md 4.1, 11)."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, status

from app.api.v1.catalog import _num
from app.auth.dependencies import CurrentUserDep
from app.db.session import DbSession
from app.errors import ProblemError
from app.schemas.catalog import ProgramSummary
from app.schemas.wallet import (
    MemberRef,
    WalletCard,
    WalletCardCreate,
    WalletCardsResponse,
    WalletCardUpdate,
    WalletCatalogCard,
)
from app.services.wallet import WalletError, WalletRow, WalletService

router = APIRouter(prefix="/wallet", tags=["wallet"])


@contextmanager
def wallet_errors() -> Iterator[None]:
    try:
        yield
    except WalletError as exc:
        raise ProblemError(exc.status, exc.detail) from exc


def _wallet_card(row: WalletRow) -> WalletCard:
    uc, card = row.user_card, row.card
    return WalletCard(
        id=uc.id,
        card=WalletCatalogCard(
            slug=card.slug,
            name=card.name,
            issuer=row.issuer.name,
            network=row.network.name,
            color=card.color,
            program=ProgramSummary(
                slug=row.program.slug,
                name=row.program.name,
                kind=row.program.kind.value,
                default_cpp=_num(row.program.default_cpp),
            ),
            annual_fee_cents=row.fee.annual_fee_cents if row.fee else None,
            last_verified_on=card.last_verified_on,
        ),
        member=MemberRef(id=row.member.id, name=row.member.name),
        opened_on=uc.opened_on,
        closed_on=uc.closed_on,
        status=uc.status.value,
        nickname=uc.nickname,
        notes=uc.notes,
        counts_toward_524=uc.counts_toward_524,
    )


def _today() -> datetime:
    return datetime.now(UTC)


@router.get("/cards", operation_id="listWalletCards")
async def list_wallet_cards(user: CurrentUserDep, session: DbSession) -> WalletCardsResponse:
    rows = await WalletService(session, user.id).list_cards(_today().date())
    return WalletCardsResponse(cards=[_wallet_card(r) for r in rows])


@router.post("/cards", operation_id="addWalletCard", status_code=status.HTTP_201_CREATED)
async def add_wallet_card(
    body: WalletCardCreate, user: CurrentUserDep, session: DbSession
) -> WalletCard:
    with wallet_errors():
        row = await WalletService(session, user.id).add(body.model_dump(), _today().date())
    return _wallet_card(row)


@router.patch("/cards/{user_card_id}", operation_id="updateWalletCard")
async def update_wallet_card(
    user_card_id: UUID, body: WalletCardUpdate, user: CurrentUserDep, session: DbSession
) -> WalletCard:
    with wallet_errors():
        row = await WalletService(session, user.id).update(
            user_card_id, body.model_dump(exclude_unset=True), _today().date()
        )
    return _wallet_card(row)


@router.delete(
    "/cards/{user_card_id}",
    operation_id="removeWalletCard",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def remove_wallet_card(user_card_id: UUID, user: CurrentUserDep, session: DbSession) -> None:
    with wallet_errors():
        await WalletService(session, user.id).remove(user_card_id)
