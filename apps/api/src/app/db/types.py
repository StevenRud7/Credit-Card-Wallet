"""Reusable column types.

amount_cents: Mapped[Cents]        -> BIGINT (money is ALWAYS integer cents)
fx_fee_bps:   Mapped[Bps]          -> INTEGER (basis points)
multiplier:   Mapped[Decimal]      -> NUMERIC(12, 6) (see Base.type_annotation_map)
status:       Mapped[X] = mapped_column(str_enum(X))  -> VARCHAR + CHECK constraint
"""

from __future__ import annotations

from enum import StrEnum
from typing import Annotated
from uuid import UUID

from sqlalchemy import BigInteger, Enum, Integer, String, Uuid
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import mapped_column

Cents = Annotated[int, mapped_column(BigInteger)]
Bps = Annotated[int, mapped_column(Integer)]


def str_enum[E: StrEnum](enum_cls: type[E], length: int = 32) -> Enum:
    """Store a StrEnum as VARCHAR + CHECK constraint (no Postgres ENUM types to migrate)."""
    return Enum(
        enum_cls,
        native_enum=False,
        create_constraint=True,
        length=length,
        values_callable=lambda members: [m.value for m in members],
        validate_strings=True,
    )


def uuid_array() -> ARRAY[UUID]:
    return ARRAY(Uuid(as_uuid=True))


def text_array() -> ARRAY[str]:
    return ARRAY(String(200))
