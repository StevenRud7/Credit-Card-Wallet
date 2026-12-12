"""Per-user point values (PROJECT_BRIEF.md 4.2): every program has a default cents-per-point
value (valuations.yaml); a user can override it per program. Everything is shown in
dollars using the effective value (the override, else the default)."""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from uuid import UUID

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import RewardProgram, UserProgramValuation
from app.models.enums import ProgramKind
from app.services.wallet import WalletError

MAX_CPP = Decimal(10)


@dataclass(frozen=True, slots=True)
class ValuationRow:
    program: RewardProgram
    override: Decimal | None

    @property
    def effective(self) -> Decimal:
        return self.override if self.override is not None else self.program.default_cpp


class ValuationService:
    def __init__(self, session: AsyncSession, user_id: UUID) -> None:
        self.session = session
        self.user_id = user_id

    async def list_values(self) -> list[ValuationRow]:
        overrides = {
            v.program_id: v.cpp
            for v in (
                await self.session.execute(
                    select(UserProgramValuation).where(UserProgramValuation.user_id == self.user_id)
                )
            ).scalars()
        }
        programs = (
            (await self.session.execute(select(RewardProgram).order_by(RewardProgram.name)))
            .scalars()
            .all()
        )
        return [ValuationRow(p, overrides.get(p.id)) for p in programs]

    async def set_values(self, changes: dict[str, str | None]) -> list[ValuationRow]:
        """`changes`: program slug -> cents per point (string), or None to use the default."""
        programs = {
            p.slug: p
            for p in (
                await self.session.execute(
                    select(RewardProgram).where(RewardProgram.slug.in_(list(changes)))
                )
            ).scalars()
        }
        for slug, raw in changes.items():
            program = programs.get(slug)
            if program is None:
                raise WalletError(422, f"Unknown reward program {slug!r}.")
            await self.session.execute(
                delete(UserProgramValuation).where(
                    UserProgramValuation.user_id == self.user_id,
                    UserProgramValuation.program_id == program.id,
                )
            )
            if raw is None:
                continue
            if program.kind is ProgramKind.CASH:
                raise WalletError(422, f"{program.name} is cash back: 1 point is always 1 cent.")
            try:
                cpp = Decimal(raw)
            except InvalidOperation:
                raise WalletError(422, f"{raw!r} isn't a number of cents.") from None
            if not cpp.is_finite() or cpp < 0 or cpp > MAX_CPP:
                raise WalletError(422, "A point value must be between 0 and 10 cents.")
            self.session.add(
                UserProgramValuation(user_id=self.user_id, program_id=program.id, cpp=cpp)
            )
        await self.session.commit()
        return await self.list_values()
