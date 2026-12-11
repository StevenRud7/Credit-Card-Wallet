"""Point valuation: effective cents-per-point and points <-> dollars."""

from __future__ import annotations

from decimal import Decimal

from app.domain.types import EngineContext

CENTS_PER_DOLLAR = Decimal(100)


def effective_cpp(program: str, ctx: EngineContext) -> Decimal:
    """User override if set, otherwise the program's default (PROJECT_BRIEF.md 8.1)."""
    override = ctx.cpp_overrides.get(program)
    if override is not None:
        return override
    try:
        return ctx.programs[program].default_cpp
    except KeyError as exc:
        raise KeyError(f"unknown reward program: {program}") from exc


def points_for(amount_cents: int | Decimal, multiplier: Decimal) -> Decimal:
    """Points earned on an amount: dollars x multiplier (unrounded)."""
    return Decimal(amount_cents) * multiplier / CENTS_PER_DOLLAR


def points_value_cents(points: Decimal, program: str, ctx: EngineContext) -> Decimal:
    """Dollar value of points, in (fractional) cents."""
    return points * effective_cpp(program, ctx)
