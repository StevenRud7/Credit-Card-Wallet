"""transactions: via_portal

Portal rates (e.g. 5x on Chase Travel, 10x on Capital One Travel hotels) only apply to
purchases booked through the issuer's portal, so a transaction records whether it was.

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-12 23:10:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0004"
down_revision: str | Sequence[str] | None = "0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "transactions",
        sa.Column("via_portal", sa.Boolean(), server_default=sa.text("false"), nullable=False),
    )


def downgrade() -> None:
    op.drop_column("transactions", "via_portal")
