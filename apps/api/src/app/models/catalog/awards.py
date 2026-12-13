"""Card awards valued in points rather than cash (seeded from card files' `point_awards`).

Examples: an anniversary free night valued at its points cap (Marriott up to 35,000), a
free night after $15,000 of spend in a calendar year (Hilton Surpass), or anniversary
bonus points (Southwest). Fee checks value them with the program's cents per point.
"""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import CheckConstraint, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.db.mixins import EffectiveDatedMixin, UUIDPrimaryKeyMixin, valid_range_check
from app.db.types import Cents, str_enum
from app.models.enums import CreditFrequency, ResetBasis


class CardPointAward(UUIDPrimaryKeyMixin, EffectiveDatedMixin, Base):
    __tablename__ = "card_point_awards"

    card_id: Mapped[UUID] = mapped_column(ForeignKey("cards.id", ondelete="CASCADE"), index=True)
    # Stable id from the card YAML (e.g. "anniversary-free-night").
    key: Mapped[str] = mapped_column(String(100))
    name: Mapped[str] = mapped_column(String(200))
    program_id: Mapped[UUID] = mapped_column(ForeignKey("reward_programs.id", ondelete="RESTRICT"))
    points: Mapped[int]
    # Same periods as card credits (the engine's PointsAward).
    frequency: Mapped[CreditFrequency] = mapped_column(str_enum(CreditFrequency))
    every_n_years: Mapped[int | None]
    reset_basis: Mapped[ResetBasis] = mapped_column(str_enum(ResetBasis))
    # Earned only after this much spend on the card in the reset period.
    unlock_spend_cents: Mapped[Cents | None]
    notes: Mapped[str | None] = mapped_column(Text)

    __table_args__ = (
        valid_range_check(),
        CheckConstraint("points > 0", name="points_positive"),
        CheckConstraint(
            "frequency <> 'every_n_years' OR every_n_years >= 1", name="every_n_years_set"
        ),
        CheckConstraint(
            "unlock_spend_cents IS NULL OR unlock_spend_cents > 0", name="unlock_positive"
        ),
    )
