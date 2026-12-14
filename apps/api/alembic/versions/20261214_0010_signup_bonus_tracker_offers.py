"""Sign-up bonus trackers: targeted offers, received date, one tracker per card

- signup_bonus_trackers.min_spend_cents / reward_points / reward_cents: the user's own
  (targeted) offer terms; NULL = the catalog offer's.
- signup_bonus_trackers.received_on: when the issuer paid the bonus.
- signup_bonus_id is nullable (a targeted offer on a card with no catalog offer) and is
  set NULL if the catalog offer row goes away (the tracker keeps its own dates).
- One tracker per wallet card.

Revision ID: 0010
Revises: 0008 (TEMPORARY: the lead re-chains this onto 0009)
Create Date: 2026-12-14 12:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0010"
# TEMPORARY: B2 owns 0009 in parallel; the lead re-chains this onto "0009" at merge.
down_revision: str | Sequence[str] | None = "0008"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "signup_bonus_trackers"
FK = "fk_signup_bonus_trackers_signup_bonus_id_signup_bonuses"
CHECKS = {
    "min_spend_non_negative": "min_spend_cents IS NULL OR min_spend_cents >= 0",
    "points_positive": "reward_points IS NULL OR reward_points > 0",
    "cents_positive": "reward_cents IS NULL OR reward_cents > 0",
    "points_or_cents": "reward_points IS NULL OR reward_cents IS NULL",
}


def upgrade() -> None:
    op.add_column(TABLE, sa.Column("min_spend_cents", sa.BigInteger(), nullable=True))
    op.add_column(TABLE, sa.Column("reward_points", sa.Integer(), nullable=True))
    op.add_column(TABLE, sa.Column("reward_cents", sa.BigInteger(), nullable=True))
    op.add_column(TABLE, sa.Column("received_on", sa.Date(), nullable=True))
    for name, condition in CHECKS.items():
        op.create_check_constraint(name, TABLE, condition)
    op.alter_column(TABLE, "signup_bonus_id", existing_type=sa.Uuid(), nullable=True)
    op.drop_constraint(FK, TABLE, type_="foreignkey")
    op.create_foreign_key(
        FK, TABLE, "signup_bonuses", ["signup_bonus_id"], ["id"], ondelete="SET NULL"
    )
    op.create_unique_constraint(op.f("uq_signup_bonus_trackers_user_card_id"), TABLE, ["user_card_id"])


def downgrade() -> None:
    op.drop_constraint(op.f("uq_signup_bonus_trackers_user_card_id"), TABLE, type_="unique")
    op.drop_constraint(FK, TABLE, type_="foreignkey")
    # Trackers without a catalog offer can't be kept by the old schema.
    op.execute(f"DELETE FROM {TABLE} WHERE signup_bonus_id IS NULL")
    op.create_foreign_key(
        FK, TABLE, "signup_bonuses", ["signup_bonus_id"], ["id"], ondelete="RESTRICT"
    )
    op.alter_column(TABLE, "signup_bonus_id", existing_type=sa.Uuid(), nullable=False)
    for name in CHECKS:
        op.drop_constraint(op.f(f"ck_{TABLE}_{name}"), TABLE, type_="check")
    op.drop_column(TABLE, "received_on")
    op.drop_column(TABLE, "reward_cents")
    op.drop_column(TABLE, "reward_points")
    op.drop_column(TABLE, "min_spend_cents")
