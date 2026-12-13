"""Household points sharing, point awards, transfer-partner and product-change details

- reward_programs.household_sharing_scope (none / authorized_users / household / anyone;
  NULL = not researched) and reward_programs.household_sharing (details + sources).
- point_pooling_rules.household: the pooling also works across household members.
- card_point_awards: awards valued in points (anniversary free nights, bonus points).
- transfer_partners.requires_any_card_ids / notes / sources (card-specific ratios).
- product_change_paths.kind / confidence / sources.
- issuer_rules.rule_type: 'not_while_holding'.

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-13 18:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0008"
down_revision: str | Sequence[str] | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

RULE_TYPES = (
    "max_new_accounts_in_window",
    "bonus_once_per_lifetime",
    "bonus_cooldown_months",
    "application_velocity",
    "max_open_cards",
    "custom",
)


def _json() -> sa.types.TypeEngine[object]:
    return sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql")


def _enum(name: str, *values: str) -> sa.Enum:
    return sa.Enum(*values, name=name, native_enum=False, create_constraint=True, length=32)


def _check(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN (" + ", ".join(f"'{v}'" for v in values) + ")"


def _replace_rule_types(values: tuple[str, ...]) -> None:
    op.drop_constraint(op.f("ck_issuer_rules_issuerruletype"), "issuer_rules", type_="check")
    op.create_check_constraint("issuerruletype", "issuer_rules", _check("rule_type", values))


def upgrade() -> None:
    op.add_column(
        "reward_programs",
        sa.Column(
            "household_sharing_scope",
            _enum("householdsharingscope", "none", "authorized_users", "household", "anyone"),
            nullable=True,
        ),
    )
    op.add_column("reward_programs", sa.Column("household_sharing", _json(), nullable=True))
    op.add_column(
        "point_pooling_rules",
        sa.Column("household", sa.Boolean(), server_default=sa.text("false"), nullable=False),
    )
    op.add_column(
        "transfer_partners",
        sa.Column(
            "requires_any_card_ids",
            postgresql.ARRAY(sa.Uuid()),
            server_default=sa.text("'{}'"),
            nullable=False,
        ),
    )
    op.add_column("transfer_partners", sa.Column("notes", sa.Text(), nullable=True))
    op.add_column(
        "transfer_partners",
        sa.Column("sources", _json(), server_default=sa.text("'[]'"), nullable=False),
    )
    op.add_column(
        "product_change_paths",
        sa.Column("kind", _enum("productchangekind", "downgrade", "upgrade", "lateral"), nullable=True),
    )
    op.add_column(
        "product_change_paths",
        sa.Column(
            "confidence",
            _enum("ruleconfidence", "official", "widely_reported", "anecdotal"),
            nullable=True,
        ),
    )
    op.add_column(
        "product_change_paths",
        sa.Column("sources", _json(), server_default=sa.text("'[]'"), nullable=False),
    )
    _replace_rule_types((*RULE_TYPES, "not_while_holding"))

    op.create_table(
        "card_point_awards",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("card_id", sa.Uuid(), nullable=False),
        sa.Column("key", sa.String(length=100), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("program_id", sa.Uuid(), nullable=False),
        sa.Column("points", sa.Integer(), nullable=False),
        sa.Column(
            "frequency",
            _enum(
                "creditfrequency", "monthly", "quarterly", "semiannual", "annual", "every_n_years"
            ),
            nullable=False,
        ),
        sa.Column("every_n_years", sa.Integer(), nullable=True),
        sa.Column(
            "reset_basis", _enum("resetbasis", "calendar", "cardmember_year"), nullable=False
        ),
        sa.Column("unlock_spend_cents", sa.BigInteger(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("valid_from", sa.Date(), nullable=False),
        sa.Column("valid_to", sa.Date(), nullable=True),
        sa.CheckConstraint("points > 0", name=op.f("ck_card_point_awards_points_positive")),
        sa.CheckConstraint(
            "frequency <> 'every_n_years' OR every_n_years >= 1",
            name=op.f("ck_card_point_awards_every_n_years_set"),
        ),
        sa.CheckConstraint(
            "unlock_spend_cents IS NULL OR unlock_spend_cents > 0",
            name=op.f("ck_card_point_awards_unlock_positive"),
        ),
        sa.CheckConstraint(
            "valid_to IS NULL OR valid_to > valid_from",
            name=op.f("ck_card_point_awards_valid_range"),
        ),
        sa.ForeignKeyConstraint(
            ["card_id"],
            ["cards.id"],
            name=op.f("fk_card_point_awards_card_id_cards"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["program_id"],
            ["reward_programs.id"],
            name=op.f("fk_card_point_awards_program_id_reward_programs"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_card_point_awards")),
    )
    op.create_index(
        op.f("ix_card_point_awards_card_id"), "card_point_awards", ["card_id"], unique=False
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_card_point_awards_card_id"), table_name="card_point_awards")
    op.drop_table("card_point_awards")
    op.execute("DELETE FROM issuer_rules WHERE rule_type = 'not_while_holding'")
    _replace_rule_types(RULE_TYPES)
    op.drop_column("product_change_paths", "sources")
    op.drop_column("product_change_paths", "confidence")
    op.drop_column("product_change_paths", "kind")
    op.drop_column("transfer_partners", "sources")
    op.drop_column("transfer_partners", "notes")
    op.drop_column("transfer_partners", "requires_any_card_ids")
    op.drop_column("point_pooling_rules", "household")
    op.drop_column("reward_programs", "household_sharing")
    op.drop_column("reward_programs", "household_sharing_scope")
