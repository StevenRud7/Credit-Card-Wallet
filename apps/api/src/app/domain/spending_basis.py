"""Which spending to value cards on, when a member has logged little or none.

A card's category rates only show up in yearly values through spending. With a few weeks
of logged purchases (or none), a 5%-on-groceries card would look worthless next to its
sign-up bonus. So, until `FULL_CONFIDENCE_DAYS` of spending are logged, values use a blend
of the member's own spending (scaled to a year) and a typical household's
(`typical_spending.TYPICAL_YEARLY_CENTS`):

    weight   = logged days / FULL_CONFIDENCE_DAYS   (0 with nothing logged, at most 1)
    yearly_c = weight * logged_c * 365-ish scale + (1 - weight) * typical_c

- logged days: from the first purchase in the 12-month analysis period to `as_of`,
  inclusive; the yearly scale uses at least `MIN_SCALE_DAYS` so a single day of spending
  doesn't explode (as the planner's `value.MIN_COVERED_DAYS`). Refunds are left out.
- source: "transactions" (enough logged: the transactions themselves are used, with their
  merchants), "blended", "typical" (nothing logged), or "profile" (the user entered
  yearly amounts; used as given).

A blend is a spending profile (category -> yearly cents, rounded half up, zeros dropped),
so merchant-specific rules aren't applied to the logged part. That only happens while
fewer than `FULL_CONFIDENCE_DAYS` are logged.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal

from app.domain.fit import analysis_period
from app.domain.types import Transaction

FULL_CONFIDENCE_DAYS = 90
MIN_SCALE_DAYS = 30

BasisSource = Literal["transactions", "blended", "typical", "profile"]


@dataclass(frozen=True, slots=True)
class SpendingBasis:
    source: BasisSource
    # Days of logged spending in the analysis period (0: none).
    logged_days: int
    # Share of the values that comes from logged spending, 0..1.
    logged_weight: Decimal
    # Yearly cents by category; None when source is "transactions".
    profile: dict[str, int] | None

    @property
    def uses_typical(self) -> bool:
        return self.source in ("blended", "typical")


def _round(value: Decimal) -> int:
    return int(value.quantize(Decimal(1), rounding=ROUND_HALF_UP))


def spending_basis(
    transactions: Iterable[Transaction] | None,
    as_of: date,
    typical: Mapping[str, int],
    *,
    profile: Mapping[str, int] | None = None,
) -> SpendingBasis:
    """The spending to value cards on (see the module docstring)."""
    if profile is not None:
        return SpendingBasis("profile", 0, Decimal(1), dict(profile))
    start, end = analysis_period(as_of)
    purchases = [
        t
        for t in transactions or ()
        if t.spend.amount_cents > 0 and start <= t.spend.occurred_on <= end
    ]
    days = (end - min(t.spend.occurred_on for t in purchases)).days + 1 if purchases else 0
    if days >= FULL_CONFIDENCE_DAYS:
        return SpendingBasis("transactions", days, Decimal(1), None)
    weight = Decimal(days) / Decimal(FULL_CONFIDENCE_DAYS)
    full = (end - start).days + 1
    scale = Decimal(full) / Decimal(max(days, MIN_SCALE_DAYS))
    logged: dict[str, int] = defaultdict(int)
    for t in purchases:
        logged[t.spend.category] += t.spend.amount_cents
    blended: dict[str, int] = {}
    for category in sorted(logged.keys() | typical.keys()):
        value = _round(
            weight * Decimal(logged.get(category, 0)) * scale
            + (1 - weight) * Decimal(typical.get(category, 0))
        )
        if value > 0:
            blended[category] = value
    return SpendingBasis("blended" if purchases else "typical", days, weight, blended)
