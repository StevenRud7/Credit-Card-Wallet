"""Apple Pay-only earn rules and first-year rewards matches

- earn_rules.apple_pay_only: the rule only applies when paying with Apple Pay.
- user_cards.pays_with_apple_pay: the holder pays with Apple Pay (default true), so a
  user can switch Apple Pay-only rules off for their card.
- signup_bonuses.match_multiplier / match_days: a first-year rewards match (Discover's
  Cashback Match). An offer may now be a match alone (no points or cents).

Revision ID: 0011
Revises: 0010
Create Date: 2026-12-22 12:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0011"
down_revision: str | Sequence[str] | None = "0010"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

BONUSES = "signup_bonuses"
OLD_ONE_REWARD = "(reward_points IS NULL) <> (reward_cents IS NULL)"
NEW_ONE_REWARD = (
    "(reward_points IS NULL OR reward_cents IS NULL) AND (reward_points IS NOT NULL "
    "OR reward_cents IS NOT NULL OR match_multiplier IS NOT NULL)"
)
MATCH_COMPLETE = (
    "(match_multiplier IS NULL) = (match_days IS NULL) AND "
    "(match_multiplier IS NULL OR (match_multiplier > 0 AND match_days > 0))"
)


def upgrade() -> None:
    op.add_column(
        "earn_rules",
        sa.Column("apple_pay_only", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column(
        "user_cards",
        sa.Column("pays_with_apple_pay", sa.Boolean(), nullable=False, server_default=sa.true()),
    )
    op.add_column(BONUSES, sa.Column("match_multiplier", sa.Numeric(), nullable=True))
    op.add_column(BONUSES, sa.Column("match_days", sa.Integer(), nullable=True))
    op.drop_constraint(op.f(f"ck_{BONUSES}_one_reward"), BONUSES, type_="check")
    op.create_check_constraint("one_reward", BONUSES, NEW_ONE_REWARD)
    op.create_check_constraint("match_complete", BONUSES, MATCH_COMPLETE)


def downgrade() -> None:
    # Match-only offers can't be kept by the old schema.
    op.execute(f"DELETE FROM {BONUSES} WHERE reward_points IS NULL AND reward_cents IS NULL")
    op.drop_constraint(op.f(f"ck_{BONUSES}_match_complete"), BONUSES, type_="check")
    op.drop_constraint(op.f(f"ck_{BONUSES}_one_reward"), BONUSES, type_="check")
    op.create_check_constraint("one_reward", BONUSES, OLD_ONE_REWARD)
    op.drop_column(BONUSES, "match_days")
    op.drop_column(BONUSES, "match_multiplier")
    op.drop_column("user_cards", "pays_with_apple_pay")
    op.drop_column("earn_rules", "apple_pay_only")
