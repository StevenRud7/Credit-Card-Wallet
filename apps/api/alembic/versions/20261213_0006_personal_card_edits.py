"""Personal card edits (user_earn_rules, user_hidden_earn_rules, user_rotating_quarters)

A user can adjust their OWN copy of a card: add an earn rule the catalog missed, hide one
that doesn't apply to them, or enter a rotating quarter's terms. These rows only ever
change that user's wallet card; the shared catalog is never edited by users.

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-13 13:47:46
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0006"
down_revision: str | Sequence[str] | None = "0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "user_earn_rules",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("user_card_id", sa.Uuid(), nullable=False),
        sa.Column(
            "match_type",
            sa.Enum(
                "base",
                "category",
                "merchant",
                "portal",
                "rotating",
                "choice",
                name="earnmatchtype",
                native_enum=False,
                create_constraint=True,
                length=32,
            ),
            nullable=False,
        ),
        sa.Column("category_id", sa.Uuid(), nullable=True),
        sa.Column("merchant_id", sa.Uuid(), nullable=True),
        sa.Column("multiplier", sa.Numeric(precision=12, scale=6), nullable=False),
        sa.Column("cap_amount_cents", sa.BigInteger(), nullable=True),
        sa.Column(
            "cap_period",
            sa.Enum(
                "month",
                "quarter",
                "calendar_year",
                "cardmember_year",
                "lifetime",
                name="capperiod",
                native_enum=False,
                create_constraint=True,
                length=32,
            ),
            nullable=True,
        ),
        sa.Column("rate_after_cap", sa.Numeric(precision=12, scale=6), nullable=True),
        sa.Column("valid_from", sa.Date(), nullable=True),
        sa.Column("valid_to", sa.Date(), nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "match_type <> 'category' OR category_id IS NOT NULL",
            name=op.f("ck_user_earn_rules_category_rule_has_category"),
        ),
        sa.CheckConstraint(
            "match_type <> 'merchant' OR merchant_id IS NOT NULL",
            name=op.f("ck_user_earn_rules_merchant_rule_has_merchant"),
        ),
        sa.CheckConstraint(
            "match_type IN ('base', 'category', 'merchant', 'portal')",
            name=op.f("ck_user_earn_rules_match_type_allowed"),
        ),
        sa.CheckConstraint(
            "(cap_amount_cents IS NULL) = (cap_period IS NULL)",
            name=op.f("ck_user_earn_rules_cap_amount_and_period"),
        ),
        sa.CheckConstraint(
            "cap_amount_cents IS NULL OR cap_amount_cents > 0",
            name=op.f("ck_user_earn_rules_cap_positive"),
        ),
        sa.CheckConstraint(
            "multiplier >= 0 AND multiplier <= 100",
            name=op.f("ck_user_earn_rules_multiplier_range"),
        ),
        sa.CheckConstraint(
            "valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from",
            name=op.f("ck_user_earn_rules_valid_range"),
        ),
        sa.ForeignKeyConstraint(
            ["category_id"],
            ["categories.id"],
            name=op.f("fk_user_earn_rules_category_id_categories"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["merchant_id"],
            ["merchants.id"],
            name=op.f("fk_user_earn_rules_merchant_id_merchants"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "user_card_id"],
            ["user_cards.user_id", "user_cards.id"],
            name="fk_user_earn_rules_user_card_id_same_user",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_user_earn_rules_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_user_earn_rules")),
    )
    op.create_index(
        op.f("ix_user_earn_rules_user_card_id"), "user_earn_rules", ["user_card_id"], unique=False
    )
    op.create_index(
        op.f("ix_user_earn_rules_user_id"), "user_earn_rules", ["user_id"], unique=False
    )
    op.create_table(
        "user_rotating_quarters",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("user_card_id", sa.Uuid(), nullable=False),
        sa.Column("year", sa.Integer(), nullable=False),
        sa.Column("quarter", sa.Integer(), nullable=False),
        sa.Column("category_ids", postgresql.ARRAY(sa.Uuid()), nullable=False),
        sa.Column("merchant_ids", postgresql.ARRAY(sa.Uuid()), nullable=False),
        sa.Column("multiplier", sa.Numeric(precision=12, scale=6), nullable=False),
        sa.Column("cap_amount_cents", sa.BigInteger(), nullable=True),
        sa.Column("requires_activation", sa.Boolean(), nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "cap_amount_cents IS NULL OR cap_amount_cents > 0",
            name=op.f("ck_user_rotating_quarters_cap_positive"),
        ),
        sa.CheckConstraint(
            "multiplier >= 0 AND multiplier <= 100",
            name=op.f("ck_user_rotating_quarters_multiplier_range"),
        ),
        sa.CheckConstraint(
            "quarter BETWEEN 1 AND 4", name=op.f("ck_user_rotating_quarters_quarter_range")
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "user_card_id"],
            ["user_cards.user_id", "user_cards.id"],
            name="fk_user_rotating_quarters_user_card_id_same_user",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_user_rotating_quarters_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_user_rotating_quarters")),
        sa.UniqueConstraint(
            "user_card_id",
            "year",
            "quarter",
            name=op.f("uq_user_rotating_quarters_user_card_id_year_quarter"),
        ),
    )
    op.create_index(
        op.f("ix_user_rotating_quarters_user_card_id"),
        "user_rotating_quarters",
        ["user_card_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_user_rotating_quarters_user_id"),
        "user_rotating_quarters",
        ["user_id"],
        unique=False,
    )
    op.create_table(
        "user_hidden_earn_rules",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("user_card_id", sa.Uuid(), nullable=False),
        sa.Column("earn_rule_id", sa.Uuid(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["earn_rule_id"],
            ["earn_rules.id"],
            name=op.f("fk_user_hidden_earn_rules_earn_rule_id_earn_rules"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "user_card_id"],
            ["user_cards.user_id", "user_cards.id"],
            name="fk_user_hidden_earn_rules_user_card_id_same_user",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_user_hidden_earn_rules_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_user_hidden_earn_rules")),
        sa.UniqueConstraint(
            "user_card_id",
            "earn_rule_id",
            name=op.f("uq_user_hidden_earn_rules_user_card_id_earn_rule_id"),
        ),
    )
    op.create_index(
        op.f("ix_user_hidden_earn_rules_user_card_id"),
        "user_hidden_earn_rules",
        ["user_card_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_user_hidden_earn_rules_user_id"),
        "user_hidden_earn_rules",
        ["user_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_user_hidden_earn_rules_user_id"), table_name="user_hidden_earn_rules")
    op.drop_index(
        op.f("ix_user_hidden_earn_rules_user_card_id"), table_name="user_hidden_earn_rules"
    )
    op.drop_table("user_hidden_earn_rules")
    op.drop_index(op.f("ix_user_rotating_quarters_user_id"), table_name="user_rotating_quarters")
    op.drop_index(
        op.f("ix_user_rotating_quarters_user_card_id"), table_name="user_rotating_quarters"
    )
    op.drop_table("user_rotating_quarters")
    op.drop_index(op.f("ix_user_earn_rules_user_id"), table_name="user_earn_rules")
    op.drop_index(op.f("ix_user_earn_rules_user_card_id"), table_name="user_earn_rules")
    op.drop_table("user_earn_rules")
