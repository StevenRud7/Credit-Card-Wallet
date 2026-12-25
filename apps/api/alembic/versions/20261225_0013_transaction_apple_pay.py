"""Per-purchase Apple Pay

- transactions.paid_with_apple_pay: True/False when the purchase says whether Apple Pay was
  used, NULL to follow the card's pays_with_apple_pay setting.

Revision ID: 0013
Revises: 0012
Create Date: 2026-12-25 12:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0013"
down_revision: str | Sequence[str] | None = "0012"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("transactions", sa.Column("paid_with_apple_pay", sa.Boolean(), nullable=True))


def downgrade() -> None:
    op.drop_column("transactions", "paid_with_apple_pay")
