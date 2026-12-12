"""earn_rules: min_transaction_cents and intro_months

Two earn-rule conditions found while verifying cards: a minimum purchase size (Peloton
"purchases over $150") and intro rates that last N months from account opening (Bank of
America Customized Cash: 6% in the first year).

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-12 22:30:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003"
down_revision: str | Sequence[str] | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("earn_rules", sa.Column("min_transaction_cents", sa.BigInteger(), nullable=True))
    op.add_column("earn_rules", sa.Column("intro_months", sa.Integer(), nullable=True))
    op.create_check_constraint(
        "min_positive", "earn_rules", "min_transaction_cents IS NULL OR min_transaction_cents > 0"
    )
    op.create_check_constraint("intro_positive", "earn_rules", "intro_months IS NULL OR intro_months > 0")


def downgrade() -> None:
    op.drop_constraint(op.f("ck_earn_rules_intro_positive"), "earn_rules", type_="check")
    op.drop_constraint(op.f("ck_earn_rules_min_positive"), "earn_rules", type_="check")
    op.drop_column("earn_rules", "intro_months")
    op.drop_column("earn_rules", "min_transaction_cents")
