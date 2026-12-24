"""Categories where Apple Pay usually isn't possible

- categories.apple_pay_accepted: false for bills usually paid by bank transfer, autopay or
  card number (utilities, insurance, rent...). Apple Pay-only earn rules skip them.

Revision ID: 0012
Revises: 0011
Create Date: 2026-12-24 12:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0012"
down_revision: str | Sequence[str] | None = "0011"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "categories",
        sa.Column("apple_pay_accepted", sa.Boolean(), nullable=False, server_default=sa.true()),
    )


def downgrade() -> None:
    op.drop_column("categories", "apple_pay_accepted")
