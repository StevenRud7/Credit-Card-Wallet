"""The user's wallet: cards they hold (PROJECT_BRIEF.md 4.1, 11)."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Path, status

from app.api.v1.catalog import _num
from app.auth.dependencies import CurrentUserDep
from app.db.session import DbSession
from app.errors import ProblemError
from app.schemas.catalog import CategoryRef, ProgramSummary
from app.schemas.spending import MerchantRef
from app.schemas.wallet import (
    CapOut,
    CardTermsResponse,
    CatalogRuleOut,
    ChoiceIn,
    ChoiceStatus,
    MemberRef,
    QuarterStatus,
    QuarterTermsOut,
    WalletCard,
    WalletCardCreate,
    WalletCardsResponse,
    WalletCardUpdate,
    WalletCatalogCard,
    YourQuarterIn,
    YourRuleIn,
    YourRuleOut,
)
from app.services.card_edits import CardEditsService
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
        pays_with_apple_pay=uc.pays_with_apple_pay,
        apple_pay_rules=row.apple_pay_rules,
        rotating=[
            QuarterStatus(
                year=q.year,
                quarter=q.quarter,
                categories=q.categories,
                activated=q.activated,
                activation_deadline=q.activation_deadline,
                current=q.current,
                yours=q.yours,
            )
            for q in state.rotating
        ],
        customized=state.customized,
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


# ---- Personal card edits: only the signed-in user's own wallet card ----


def _cap_out(amount: int | None, period: Any, rate: Any) -> CapOut | None:
    if amount is None or period is None:
        return None
    return CapOut(
        amount_cents=amount,
        period=period.value,
        rate_after_cap=_num(rate if rate is not None else 1),
    )


def _cat(c: Any) -> CategoryRef | None:
    return CategoryRef(slug=c.slug, name=c.name) if c is not None else None


def _merch(m: Any) -> MerchantRef | None:
    return MerchantRef(slug=m.slug, name=m.name) if m is not None else None


async def _terms(session: DbSession, user_id: UUID, user_card_id: UUID) -> CardTermsResponse:
    view = await CardEditsService(session, user_id).terms(user_card_id, _today().date())
    row = await WalletService(session, user_id).get(user_card_id, _today().date())
    return CardTermsResponse(
        user_card_id=view.user_card.id,
        card_name=view.user_card.nickname or row.card.name,
        customized=view.customized,
        catalog_rules=[
            CatalogRuleOut(
                id=v.rule.id,
                match_type=v.rule.match_type.value,
                category=_cat(v.category),
                merchant=_merch(v.merchant),
                multiplier=_num(v.rule.multiplier),
                cap=_cap_out(
                    v.cap.cap_amount_cents if v.cap else None,
                    v.cap.period if v.cap else None,
                    v.cap.rate_after_cap if v.cap else None,
                ),
                valid_from=v.rule.valid_from,
                valid_to=v.rule.valid_to,
                notes=v.rule.notes,
                hidden=v.hidden,
                apple_pay_only=v.rule.apple_pay_only,
            )
            for v in view.catalog_rules
        ],
        your_rules=[
            YourRuleOut(
                id=v.rule.id,
                match_type=v.rule.match_type.value,
                category=_cat(v.category),
                merchant=_merch(v.merchant),
                multiplier=_num(v.rule.multiplier),
                cap=_cap_out(v.rule.cap_amount_cents, v.rule.cap_period, v.rule.rate_after_cap),
                valid_from=v.rule.valid_from,
                valid_to=v.rule.valid_to,
                note=v.rule.note,
            )
            for v in view.your_rules
        ],
        quarters=[
            QuarterTermsOut(
                year=q.year,
                quarter=q.quarter,
                categories=[CategoryRef(slug=c.slug, name=c.name) for c in q.categories],
                merchants=[MerchantRef(slug=m.slug, name=m.name) for m in q.merchants],
                multiplier=_num(q.multiplier) if q.multiplier is not None else None,
                cap_amount_cents=q.cap_amount_cents,
                requires_activation=q.requires_activation,
                yours=q.yours,
                replaced=q.replaced,
                note=q.note,
            )
            for q in view.quarters
        ],
    )


@router.get("/cards/{user_card_id}/terms", operation_id="getCardTerms")
async def get_card_terms(
    user_card_id: UUID, user: CurrentUserDep, session: DbSession
) -> CardTermsResponse:
    """This card's terms as they apply to YOU: the catalog rules (with any you turned off),
    your own rules, and rotating quarters. Your edits never change the shared catalog."""
    with wallet_errors():
        return await _terms(session, user.id, user_card_id)


@router.post("/cards/{user_card_id}/terms/rules", operation_id="addYourRule")
async def add_your_rule(
    user_card_id: UUID, body: YourRuleIn, user: CurrentUserDep, session: DbSession
) -> CardTermsResponse:
    """Add an earn rule to your own copy of the card (e.g. a bonus the catalog missed)."""
    with wallet_errors():
        await CardEditsService(session, user.id).add_rule(user_card_id, body.model_dump())
        return await _terms(session, user.id, user_card_id)


@router.delete("/cards/{user_card_id}/terms/rules/{rule_id}", operation_id="removeYourRule")
async def remove_your_rule(
    user_card_id: UUID, rule_id: UUID, user: CurrentUserDep, session: DbSession
) -> CardTermsResponse:
    with wallet_errors():
        await CardEditsService(session, user.id).remove_rule(user_card_id, rule_id)
        return await _terms(session, user.id, user_card_id)


@router.put("/cards/{user_card_id}/terms/hidden/{earn_rule_id}", operation_id="hideCatalogRule")
async def hide_catalog_rule(
    user_card_id: UUID, earn_rule_id: UUID, user: CurrentUserDep, session: DbSession
) -> CardTermsResponse:
    """Turn a catalog rule off for your card (e.g. a bonus your card doesn't have)."""
    with wallet_errors():
        await CardEditsService(session, user.id).set_hidden(user_card_id, earn_rule_id, True)
        return await _terms(session, user.id, user_card_id)


@router.delete(
    "/cards/{user_card_id}/terms/hidden/{earn_rule_id}", operation_id="restoreCatalogRule"
)
async def restore_catalog_rule(
    user_card_id: UUID, earn_rule_id: UUID, user: CurrentUserDep, session: DbSession
) -> CardTermsResponse:
    with wallet_errors():
        await CardEditsService(session, user.id).set_hidden(user_card_id, earn_rule_id, False)
        return await _terms(session, user.id, user_card_id)


@router.put("/cards/{user_card_id}/terms/rotating/{year}/{quarter}", operation_id="setYourQuarter")
async def set_your_quarter(
    user_card_id: UUID,
    year: int,
    quarter: int,
    *,
    body: YourQuarterIn,
    user: CurrentUserDep,
    session: DbSession,
) -> CardTermsResponse:
    """Your own rotating-category terms for a quarter: added, or replacing the catalog
    quarter on your card."""
    with wallet_errors():
        await CardEditsService(session, user.id).set_quarter(
            user_card_id, year, quarter, body.model_dump()
        )
        return await _terms(session, user.id, user_card_id)


@router.delete(
    "/cards/{user_card_id}/terms/rotating/{year}/{quarter}", operation_id="removeYourQuarter"
)
async def remove_your_quarter(
    user_card_id: UUID, year: int, quarter: int, user: CurrentUserDep, session: DbSession
) -> CardTermsResponse:
    with wallet_errors():
        await CardEditsService(session, user.id).remove_quarter(user_card_id, year, quarter)
        return await _terms(session, user.id, user_card_id)


@router.delete("/cards/{user_card_id}/terms", operation_id="resetCardTerms")
async def reset_card_terms(
    user_card_id: UUID, user: CurrentUserDep, session: DbSession
) -> CardTermsResponse:
    """Remove all of your edits on this card (back to the catalog terms)."""
    with wallet_errors():
        await CardEditsService(session, user.id).reset(user_card_id)
        return await _terms(session, user.id, user_card_id)
