"""Planner profile preferences and application bonus dates

- credit_profiles.spacing_days: minimum days between applications (default 90).
- credit_profiles.max_new_cards_per_year: now NOT NULL, default 4 (NULLs become 4).
- credit_profiles: checks on pause (0-24 months), yearly limit (0-24) and spacing (0-365).
- application_history.bonus_received_on: when the card's sign-up bonus was paid (bonus
  cooldown rules count from it).

Revision ID: 0009
Revises: 0008
Create Date: 2026-12-14 10:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0009"
down_revision: str | Sequence[str] | None = "0008"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "credit_profiles",
        sa.Column("spacing_days", sa.Integer(), server_default=sa.text("90"), nullable=False),
    )
    op.alter_column("credit_profiles", "spacing_days", server_default=None)
    op.execute("UPDATE credit_profiles SET max_new_cards_per_year = 4 WHERE max_new_cards_per_year IS NULL")
    op.alter_column(
        "credit_profiles", "max_new_cards_per_year", existing_type=sa.Integer(), nullable=False
    )
    op.execute(
        "UPDATE credit_profiles SET pause_months_before_loan = 24 WHERE pause_months_before_loan > 24"
    )
    op.create_check_constraint(
        op.f("ck_credit_profiles_pause_at_most_24"),
        "credit_profiles",
        "pause_months_before_loan <= 24",
    )
    op.create_check_constraint(
        op.f("ck_credit_profiles_max_new_cards_range"),
        "credit_profiles",
        "max_new_cards_per_year BETWEEN 0 AND 24",
    )
    op.create_check_constraint(
        op.f("ck_credit_profiles_spacing_range"),
        "credit_profiles",
        "spacing_days BETWEEN 0 AND 365",
    )
    op.add_column("application_history", sa.Column("bonus_received_on", sa.Date(), nullable=True))
    op.create_check_constraint(
        op.f("ck_application_history_bonus_after_applying"),
        "application_history",
        "bonus_received_on IS NULL OR bonus_received_on >= applied_on",
    )


def downgrade() -> None:
    op.drop_constraint(
        op.f("ck_application_history_bonus_after_applying"), "application_history", type_="check"
    )
    op.drop_column("application_history", "bonus_received_on")
    op.drop_constraint(op.f("ck_credit_profiles_spacing_range"), "credit_profiles", type_="check")
    op.drop_constraint(
        op.f("ck_credit_profiles_max_new_cards_range"), "credit_profiles", type_="check"
    )
    op.drop_constraint(op.f("ck_credit_profiles_pause_at_most_24"), "credit_profiles", type_="check")
    op.alter_column(
        "credit_profiles", "max_new_cards_per_year", existing_type=sa.Integer(), nullable=True
    )
    op.drop_column("credit_profiles", "spacing_days")
