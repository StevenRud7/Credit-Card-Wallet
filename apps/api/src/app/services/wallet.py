"""Wallet rules: which cards a user holds (PROJECT_BRIEF.md 4.1).

A wallet card is a catalog PRODUCT plus dates, status and an optional nickname/notes.
There are no account numbers, last-4 digits, expiry dates or CVVs anywhere; free-text
fields reject anything that looks like a card or account number.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Card,
    CardFee,
    EarnRule,
    HouseholdMember,
    Issuer,
    Network,
    RecurringExpense,
    RewardProgram,
    Transaction,
    UserCard,
)
from app.models.enums import DataStatus, UserCardStatus
from app.repositories.catalog import in_force
from app.repositories.wallet import HouseholdMemberRepository, UserCardRepository
from app.security.redaction import contains_sensitive_number

# Allow "today" in any time zone ahead of the server's UTC date.
FUTURE_TOLERANCE = timedelta(days=1)


class WalletError(Exception):
    def __init__(self, status: int, detail: str) -> None:
        super().__init__(detail)
        self.status = status
        self.detail = detail


@dataclass(frozen=True, slots=True)
class WalletRow:
    user_card: UserCard
    card: Card
    issuer: Issuer
    network: Network
    program: RewardProgram
    member: HouseholdMember
    fee: CardFee | None
    # The card has earn rates that need Apple Pay (in force today).
    apple_pay_rules: bool = False


def _check_text(value: str | None, field: str) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    if contains_sensitive_number(cleaned):
        raise WalletError(
            422, f"{field} can't contain card or account numbers. Use a name like 'Groceries card'."
        )
    return cleaned or None


def _check_dates(status: UserCardStatus, opened_on: date, closed_on: date | None) -> None:
    if opened_on > datetime.now(UTC).date() + FUTURE_TOLERANCE:
        raise WalletError(422, "The open date can't be in the future.")
    if status is UserCardStatus.OPEN and closed_on is not None:
        raise WalletError(422, "An open card has no closed date. Clear it or change the status.")
    if status is not UserCardStatus.OPEN and closed_on is None:
        raise WalletError(422, "Add the date the card was closed or changed.")
    if closed_on is not None and closed_on < opened_on:
        raise WalletError(422, "The closed date must be on or after the open date.")


class WalletService:
    def __init__(self, session: AsyncSession, user_id: UUID) -> None:
        self.session = session
        self.user_id = user_id
        self.cards = UserCardRepository(session, user_id)
        self.members = HouseholdMemberRepository(session, user_id)

    async def list_cards(self, on: date) -> list[WalletRow]:
        return await self._rows(on)

    async def get(self, user_card_id: UUID, on: date) -> WalletRow:
        rows = await self._rows(on, user_card_id)
        if not rows:
            raise WalletError(404, "Card not found in your wallet.")
        return rows[0]

    async def add(self, data: dict[str, Any], on: date) -> WalletRow:
        card = (
            await self.session.execute(
                select(Card).where(
                    Card.slug == data["card_slug"], Card.data_status == DataStatus.VERIFIED
                )
            )
        ).scalar_one_or_none()
        if card is None:
            raise WalletError(422, "Choose a card from the catalog.")
        member_id = data.get("member_id") or await self._primary_member_id()
        if await self.members.get(member_id) is None:
            raise WalletError(422, "Unknown household member.")
        status = UserCardStatus(data.get("status") or "open")
        _check_dates(status, data["opened_on"], data.get("closed_on"))
        user_card = await self.cards.add(
            UserCard(
                member_id=member_id,
                card_id=card.id,
                opened_on=data["opened_on"],
                closed_on=data.get("closed_on"),
                status=status,
                nickname=_check_text(data.get("nickname"), "Nickname"),
                notes=_check_text(data.get("notes"), "Notes"),
                counts_toward_524=data.get("counts_toward_524", True),
                pays_with_apple_pay=data.get("pays_with_apple_pay", True),
            )
        )
        await self.session.commit()
        return await self.get(user_card.id, on)

    async def update(self, user_card_id: UUID, changes: dict[str, Any], on: date) -> WalletRow:
        user_card = await self.cards.get(user_card_id)
        if user_card is None:
            raise WalletError(404, "Card not found in your wallet.")
        if "status" in changes and changes["status"] is not None:
            status = UserCardStatus(changes["status"])
            # Reopening clears the closed date unless a new one was sent.
            if status is UserCardStatus.OPEN and "closed_on" not in changes:
                changes["closed_on"] = None
        else:
            status = user_card.status
        opened_on = changes.get("opened_on") or user_card.opened_on
        closed_on = changes.get("closed_on", user_card.closed_on)
        _check_dates(status, opened_on, closed_on)

        user_card.status = status
        user_card.opened_on = opened_on
        user_card.closed_on = closed_on
        for field in ("nickname", "notes"):
            if field in changes:
                setattr(user_card, field, _check_text(changes[field], field.capitalize()))
        if changes.get("counts_toward_524") is not None:
            user_card.counts_toward_524 = changes["counts_toward_524"]
        if changes.get("pays_with_apple_pay") is not None:
            user_card.pays_with_apple_pay = changes["pays_with_apple_pay"]
        if changes.get("member_id") is not None and changes["member_id"] != user_card.member_id:
            await self._move(user_card, changes["member_id"])
        await self.session.commit()
        return await self.get(user_card_id, on)

    async def _move(self, user_card: UserCard, member_id: UUID) -> None:
        """Give the card to another member; its spending and bills follow it."""
        if await self.members.get(member_id) is None:
            raise WalletError(422, "Unknown household member.")
        user_card.member_id = member_id
        for model in (Transaction, RecurringExpense):
            await self.session.execute(
                update(model)
                .where(model.user_id == self.user_id, model.user_card_id == user_card.id)
                .values(member_id=member_id)
            )

    async def remove(self, user_card_id: UUID) -> None:
        if not await self.cards.delete(user_card_id):
            raise WalletError(404, "Card not found in your wallet.")
        await self.session.commit()

    async def _primary_member_id(self) -> UUID:
        member_id = (
            await self.session.execute(
                select(HouseholdMember.id).where(
                    HouseholdMember.user_id == self.user_id, HouseholdMember.is_primary.is_(True)
                )
            )
        ).scalar_one_or_none()
        if member_id is None:
            raise WalletError(409, "Your account has no household member yet.")
        return member_id

    async def _rows(self, on: date, only: UUID | None = None) -> list[WalletRow]:
        stmt = (
            select(UserCard, Card, Issuer, Network, RewardProgram, HouseholdMember)
            .join(Card, UserCard.card_id == Card.id)
            .join(Issuer, Card.issuer_id == Issuer.id)
            .join(Network, Card.network_id == Network.id)
            .join(RewardProgram, Card.program_id == RewardProgram.id)
            .join(HouseholdMember, UserCard.member_id == HouseholdMember.id)
            .where(UserCard.user_id == self.user_id, HouseholdMember.user_id == self.user_id)
            .order_by(UserCard.status, Issuer.name, Card.name, UserCard.opened_on)
        )
        if only is not None:
            stmt = stmt.where(UserCard.id == only)
        result = (await self.session.execute(stmt)).all()
        card_ids = {row[1].id for row in result}
        fees: dict[UUID, CardFee] = {}
        if card_ids:
            for fee in (
                await self.session.execute(
                    select(CardFee).where(CardFee.card_id.in_(card_ids), in_force(CardFee, on))
                )
            ).scalars():
                fees[fee.card_id] = fee
        apple_pay: set[UUID] = set()
        if card_ids:
            apple_pay = set(
                (
                    await self.session.execute(
                        select(EarnRule.card_id).where(
                            EarnRule.card_id.in_(card_ids),
                            EarnRule.apple_pay_only.is_(True),
                            in_force(EarnRule, on),
                        )
                    )
                ).scalars()
            )
        return [
            WalletRow(
                uc, card, issuer, network, program, member, fees.get(card.id), card.id in apple_pay
            )
            for uc, card, issuer, network, program, member in result
        ]
