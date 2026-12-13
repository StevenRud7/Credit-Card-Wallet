"""Per-card user state the engine needs: rotating-category activations and the chosen
category on "choose your category" cards (PROJECT_BRIEF.md 4.2)."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date
from uuid import UUID

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Category,
    ChoiceCategoryOption,
    ChoiceCategorySelection,
    EarnRule,
    Merchant,
    RotatingActivation,
    RotatingCalendar,
    UserCard,
    UserRotatingQuarter,
)
from app.models.enums import ChangeFrequency, EarnMatchType
from app.repositories.catalog import in_force, quarter_of
from app.repositories.wallet import UserCardRepository
from app.services.card_edits import CardEditsService
from app.services.wallet import WalletError


@dataclass(frozen=True, slots=True)
class QuarterState:
    year: int
    quarter: int
    categories: list[str]
    activated: bool
    activation_deadline: date | None
    current: bool
    # Your own quarter terms (from "Edit card details"), not the catalog's.
    yours: bool = False


@dataclass(frozen=True, slots=True)
class ChoiceState:
    options: list[Category]
    selected: Category | None
    change_frequency: ChangeFrequency


@dataclass(slots=True)
class CardState:
    rotating: list[QuarterState] = field(default_factory=list)
    choice: ChoiceState | None = None
    customized: bool = False


class CardStateService:
    def __init__(self, session: AsyncSession, user_id: UUID) -> None:
        self.session = session
        self.user_id = user_id
        self.cards = UserCardRepository(session, user_id)

    async def states(self, user_cards: list[UserCard], on: date) -> dict[UUID, CardState]:
        out: dict[UUID, CardState] = {uc.id: CardState() for uc in user_cards}
        if not user_cards:
            return out
        card_ids = {uc.card_id for uc in user_cards}
        rule_types = defaultdict(set)
        for card_id, match_type in (
            await self.session.execute(
                select(EarnRule.card_id, EarnRule.match_type).where(
                    EarnRule.card_id.in_(card_ids),
                    EarnRule.match_type.in_([EarnMatchType.ROTATING, EarnMatchType.CHOICE]),
                    in_force(EarnRule, on),
                )
            )
        ).all():
            rule_types[card_id].add(match_type)
        cat_by_id = {c.id: c for c in (await self.session.execute(select(Category))).scalars()}

        year, quarter = quarter_of(on)
        calendars = defaultdict(list)
        for cal in (
            await self.session.execute(
                select(RotatingCalendar)
                .where(
                    RotatingCalendar.card_id.in_(card_ids),
                    or_(
                        RotatingCalendar.year > year,
                        (RotatingCalendar.year == year) & (RotatingCalendar.quarter >= quarter),
                    ),
                )
                .order_by(RotatingCalendar.year, RotatingCalendar.quarter)
            )
        ).scalars():
            calendars[cal.card_id].append(cal)
        activated = {
            (a.user_card_id, a.year, a.quarter)
            for a in (
                await self.session.execute(
                    select(RotatingActivation).where(RotatingActivation.user_id == self.user_id)
                )
            ).scalars()
        }
        options = {
            o.card_id: o
            for o in (
                await self.session.execute(
                    select(ChoiceCategoryOption).where(ChoiceCategoryOption.card_id.in_(card_ids))
                )
            ).scalars()
        }
        selections = {
            s.user_card_id: s
            for s in (
                await self.session.execute(
                    select(ChoiceCategorySelection).where(
                        ChoiceCategorySelection.user_id == self.user_id,
                        in_force(ChoiceCategorySelection, on),
                    )
                )
            ).scalars()
        }

        merchant_names = dict(
            (await self.session.execute(select(Merchant.id, Merchant.name))).all()
        )
        mine: dict[UUID, list[UserRotatingQuarter]] = defaultdict(list)
        for q in (
            await self.session.execute(
                select(UserRotatingQuarter)
                .where(
                    UserRotatingQuarter.user_id == self.user_id,
                    or_(
                        UserRotatingQuarter.year > year,
                        (UserRotatingQuarter.year == year)
                        & (UserRotatingQuarter.quarter >= quarter),
                    ),
                )
                .order_by(UserRotatingQuarter.year, UserRotatingQuarter.quarter)
            )
        ).scalars():
            mine[q.user_card_id].append(q)
        customized = await CardEditsService(self.session, self.user_id).customized_ids(
            [uc.id for uc in user_cards]
        )

        for uc in user_cards:
            types = rule_types[uc.card_id]
            state = out[uc.id]
            state.customized = uc.id in customized
            own = {(q.year, q.quarter): q for q in mine[uc.id]}
            if EarnMatchType.ROTATING in types or own:
                quarters = [
                    QuarterState(
                        year=cal.year,
                        quarter=cal.quarter,
                        categories=[cat_by_id[c].name for c in cal.category_ids if c in cat_by_id],
                        activated=(uc.id, cal.year, cal.quarter) in activated,
                        activation_deadline=cal.activation_deadline,
                        current=(cal.year, cal.quarter) == (year, quarter),
                    )
                    for cal in calendars[uc.card_id]
                    if (cal.year, cal.quarter) not in own
                ]
                quarters.extend(
                    QuarterState(
                        year=q.year,
                        quarter=q.quarter,
                        categories=[cat_by_id[c].name for c in q.category_ids if c in cat_by_id]
                        + [merchant_names[m] for m in q.merchant_ids if m in merchant_names],
                        activated=(uc.id, q.year, q.quarter) in activated,
                        activation_deadline=None,
                        current=(q.year, q.quarter) == (year, quarter),
                        yours=True,
                    )
                    for q in own.values()
                )
                state.rotating = sorted(quarters, key=lambda s: (s.year, s.quarter))
            option = options.get(uc.card_id)
            if EarnMatchType.CHOICE in types and option is not None:
                sel = selections.get(uc.id)
                state.choice = ChoiceState(
                    options=[cat_by_id[c] for c in option.category_ids if c in cat_by_id],
                    selected=cat_by_id.get(sel.category_id) if sel else None,
                    change_frequency=option.change_frequency,
                )
        return out

    async def _user_card(self, user_card_id: UUID) -> UserCard:
        uc = await self.cards.get(user_card_id)
        if uc is None:
            raise WalletError(404, "Card not found in your wallet.")
        return uc

    async def set_activation(
        self, user_card_id: UUID, year: int, quarter: int, active: bool, on: date
    ) -> None:
        """Record that the user activated (or un-did activating) a rotating quarter."""
        uc = await self._user_card(user_card_id)
        has_calendar = (
            await self.session.execute(
                select(RotatingCalendar.id).where(
                    RotatingCalendar.card_id == uc.card_id,
                    RotatingCalendar.year == year,
                    RotatingCalendar.quarter == quarter,
                )
            )
        ).first()
        if has_calendar is None:
            has_calendar = (
                await self.session.execute(
                    select(UserRotatingQuarter.id).where(
                        UserRotatingQuarter.user_id == self.user_id,
                        UserRotatingQuarter.user_card_id == uc.id,
                        UserRotatingQuarter.year == year,
                        UserRotatingQuarter.quarter == quarter,
                    )
                )
            ).first()
        if has_calendar is None:
            raise WalletError(422, f"This card has no rotating categories for {year} Q{quarter}.")
        existing = (
            await self.session.execute(
                select(RotatingActivation).where(
                    RotatingActivation.user_id == self.user_id,
                    RotatingActivation.user_card_id == uc.id,
                    RotatingActivation.year == year,
                    RotatingActivation.quarter == quarter,
                )
            )
        ).scalar_one_or_none()
        if active and existing is None:
            self.session.add(
                RotatingActivation(
                    user_id=self.user_id,
                    user_card_id=uc.id,
                    year=year,
                    quarter=quarter,
                    activated_on=on,
                )
            )
        elif not active and existing is not None:
            await self.session.delete(existing)
        await self.session.commit()

    async def set_choice(self, user_card_id: UUID, category_slug: str, on: date) -> None:
        """Pick the card's bonus category from today on. Past spending keeps the earlier
        pick (selections are effective-dated)."""
        uc = await self._user_card(user_card_id)
        option = (
            await self.session.execute(
                select(ChoiceCategoryOption).where(ChoiceCategoryOption.card_id == uc.card_id)
            )
        ).scalar_one_or_none()
        if option is None:
            raise WalletError(422, "This card doesn't let you choose a category.")
        if option.change_frequency is ChangeFrequency.AUTOMATIC:
            raise WalletError(
                422, "This card picks its bonus category automatically (your top category)."
            )
        category = (
            await self.session.execute(select(Category).where(Category.slug == category_slug))
        ).scalar_one_or_none()
        if category is None or category.id not in option.category_ids:
            raise WalletError(422, "That category isn't one of this card's choices.")
        current = (
            await self.session.execute(
                select(ChoiceCategorySelection).where(
                    ChoiceCategorySelection.user_id == self.user_id,
                    ChoiceCategorySelection.user_card_id == uc.id,
                    in_force(ChoiceCategorySelection, on),
                )
            )
        ).scalar_one_or_none()
        any_before = (
            await self.session.execute(
                select(ChoiceCategorySelection.id).where(
                    ChoiceCategorySelection.user_id == self.user_id,
                    ChoiceCategorySelection.user_card_id == uc.id,
                )
            )
        ).first()
        if current is not None:
            if current.category_id == category.id:
                return
            if current.valid_from >= on:
                await self.session.delete(current)  # changed again the same day
            else:
                current.valid_to = on
        self.session.add(
            ChoiceCategorySelection(
                user_id=self.user_id,
                user_card_id=uc.id,
                category_id=category.id,
                # A first-ever pick counts from the open date, so earlier spending is scored
                # with it; later changes apply from today.
                valid_from=uc.opened_on if any_before is None else on,
            )
        )
        await self.session.flush()
        await self.session.commit()
