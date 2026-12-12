"""Billing-cycle terms, lifetime caps and spend-unlocked credits

- earn_rules.ratio_tiers: rates set by the card's other spend in the cycle vs. this
  category's spend (Bilt housing: 0.5x-1.25x).
- choice_category_options.change_frequency: 'automatic' (Citi Custom Cash: the top
  eligible category each billing cycle).
- cap_groups.period: 'lifetime' (a promo's total limit, e.g. "up to $5,000 in purchases").
- card_credits.unlock_spend_cents: credits earned after a calendar-year spend threshold.

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-13 12:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0005"
down_revision: str | Sequence[str] | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

PERIODS = ("month", "quarter", "calendar_year", "cardmember_year")
FREQUENCIES = ("monthly", "quarterly", "anytime", "annually")


def _check(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN (" + ", ".join(f"'{v}'" for v in values) + ")"


def _replace_check(table: str, name: str, column: str, values: tuple[str, ...]) -> None:
    # op.f(): the name is final; don't apply the naming convention a second time.
    op.drop_constraint(op.f(f"ck_{table}_{name}"), table, type_="check")
    op.create_check_constraint(name, table, _check(column, values))


def upgrade() -> None:
    op.add_column(
        "earn_rules",
        sa.Column(
            "ratio_tiers",
            sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql"),
            server_default=sa.text("'[]'"),
            nullable=False,
        ),
    )
    op.add_column("card_credits", sa.Column("unlock_spend_cents", sa.BigInteger(), nullable=True))
    op.create_check_constraint(
        "unlock_positive", "card_credits", "unlock_spend_cents IS NULL OR unlock_spend_cents > 0"
    )
    _replace_check("cap_groups", "capperiod", "period", (*PERIODS, "lifetime"))
    _replace_check(
        "choice_category_options",
        "changefrequency",
        "change_frequency",
        (*FREQUENCIES, "automatic"),
    )


def downgrade() -> None:
    op.execute("DELETE FROM choice_category_options WHERE change_frequency = 'automatic'")
    _replace_check("choice_category_options", "changefrequency", "change_frequency", FREQUENCIES)
    op.execute(
        "UPDATE earn_rules SET cap_group_id = NULL WHERE cap_group_id IN "
        "(SELECT id FROM cap_groups WHERE period = 'lifetime')"
    )
    op.execute("DELETE FROM cap_groups WHERE period = 'lifetime'")
    _replace_check("cap_groups", "capperiod", "period", PERIODS)
    op.drop_constraint(op.f("ck_card_credits_unlock_positive"), "card_credits", type_="check")
    op.drop_column("card_credits", "unlock_spend_cents")
    op.drop_column("earn_rules", "ratio_tiers")
