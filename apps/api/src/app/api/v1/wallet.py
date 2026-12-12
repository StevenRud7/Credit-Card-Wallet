"""The user's wallet: cards they hold (PROJECT_BRIEF.md 4.1, 11)."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Path, status

from app.api.v1.catalog import _num
from app.auth.dependencies import CurrentUserDep
from app.db.session import DbSession
from app.errors import ProblemError
from app.schemas.catalog import CategoryRef, ProgramSummary
from app.schemas.wallet import (
    ChoiceIn,
    ChoiceStatus,
    MemberRef,
    QuarterStatus,
    WalletCard,
    WalletCardCreate,
    WalletCardsResponse,
    WalletCardUpdate,
    WalletCatalogCard,
)
from app.services.card_state import CardState, CardStateService
from app.services.wallet import WalletError, WalletRow, WalletService

router = APIRouter(prefix="/wallet", tags=["wallet"])


@contextmanager
def wallet_errors() -> Iterator[None]:
    try:
        yield
    except WalletError as exc:
        raise ProblemError(exc.status, exc.detail) from exc


def _wallet_card(row: WalletRow, state: CardState | None = None) -> WalletCard:
    uc, card = row.user_card, row.card
    state = state or CardState()
    choice = state.choice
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
        rotating=[
            QuarterStatus(
                year=q.year,
                quarter=q.quarter,
                categories=q.categories,
                activated=q.activated,
                activation_deadline=q.activation_deadline,
                current=q.current,
            )
            for q in state.rotating
        ],
        choice=(
            ChoiceStatus(
                options=[CategoryRef(slug=o.slug, name=o.name) for o in choice.options],
                selected=(
                    CategoryRef(slug=choice.selected.slug, name=choice.selected.name)
                    if choice.selected
                    else None
                ),
                change_frequency=choice.change_frequency.value,
            )
            if choice
            else None
        ),
    )


async def _with_state(session: DbSession, user_id: UUID, rows: list[WalletRow]) -> list[WalletCard]:
    states = await CardStateService(session, user_id).states(
        [r.user_card for r in rows], _today().date()
    )
    return [_wallet_card(r, states.get(r.user_card.id)) for r in rows]


def _today() -> datetime:
    return datetime.now(UTC)


@router.get("/cards", operation_id="listWalletCards")
async def list_wallet_cards(user: CurrentUserDep, session: DbSession) -> WalletCardsResponse:
    rows = await WalletService(session, user.id).list_cards(_today().date())
    return WalletCardsResponse(cards=await _with_state(session, user.id, rows))


@router.post("/cards", operation_id="addWalletCard", status_code=status.HTTP_201_CREATED)
async def add_wallet_card(
    body: WalletCardCreate, user: CurrentUserDep, session: DbSession
) -> WalletCard:
    with wallet_errors():
        row = await WalletService(session, user.id).add(body.model_dump(), _today().date())
    return (await _with_state(session, user.id, [row]))[0]


@router.patch("/cards/{user_card_id}", operation_id="updateWalletCard")
async def update_wallet_card(
    user_card_id: UUID, body: WalletCardUpdate, user: CurrentUserDep, session: DbSession
) -> WalletCard:
    with wallet_errors():
        row = await WalletService(session, user.id).update(
            user_card_id, body.model_dump(exclude_unset=True), _today().date()
        )
    return (await _with_state(session, user.id, [row]))[0]


@router.delete(
    "/cards/{user_card_id}",
    operation_id="removeWalletCard",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def remove_wallet_card(user_card_id: UUID, user: CurrentUserDep, session: DbSession) -> None:
    with wallet_errors():
        await WalletService(session, user.id).remove(user_card_id)


@router.put(
    "/cards/{user_card_id}/activations/{year}/{quarter}",
    operation_id="activateQuarter",
)
async def activate_quarter(
    user_card_id: UUID,
    year: Annotated[int, Path(ge=2000, le=2100)],
    quarter: Annotated[int, Path(ge=1, le=4)],
    user: CurrentUserDep,
    session: DbSession,
) -> WalletCard:
    """Record that you activated this quarter's rotating categories with the issuer."""
    with wallet_errors():
        await CardStateService(session, user.id).set_activation(
            user_card_id, year, quarter, True, _today().date()
        )
        row = await WalletService(session, user.id).get(user_card_id, _today().date())
    return (await _with_state(session, user.id, [row]))[0]


@router.delete(
    "/cards/{user_card_id}/activations/{year}/{quarter}",
    operation_id="deactivateQuarter",
)
async def deactivate_quarter(
    user_card_id: UUID,
    year: Annotated[int, Path(ge=2000, le=2100)],
    quarter: Annotated[int, Path(ge=1, le=4)],
    user: CurrentUserDep,
    session: DbSession,
) -> WalletCard:
    with wallet_errors():
        await CardStateService(session, user.id).set_activation(
            user_card_id, year, quarter, False, _today().date()
        )
        row = await WalletService(session, user.id).get(user_card_id, _today().date())
    return (await _with_state(session, user.id, [row]))[0]


@router.put("/cards/{user_card_id}/choice", operation_id="setChoiceCategory")
async def set_choice_category(
    user_card_id: UUID, body: ChoiceIn, user: CurrentUserDep, session: DbSession
) -> WalletCard:
    """Your pick on a choose-your-category card (applies from today; a first pick also
    covers earlier spending on the card)."""
    with wallet_errors():
        await CardStateService(session, user.id).set_choice(
            user_card_id, body.category_slug, _today().date()
        )
        row = await WalletService(session, user.id).get(user_card_id, _today().date())
    return (await _with_state(session, user.id, [row]))[0]
