"""Reports, moderation, changelog notices and TOTP two-factor sign-in

- merchant_reports: `resolved_at`, one OPEN report per user + merchant + card (reporting
  again updates it), and a queue index.
- data_reports: suggested value, source URL, `resolved_at`, exactly one of card/merchant,
  and a queue index.
- merchant_card_codings: one row per merchant + card (or network) + observed category.
- data_changelog: `entry_key` so `carddata seed` loads each changelog.yaml entry once.
- notifications: `dedupe_key` so a notice is created once per user.
- mfa_totp: `last_used_step` (a code is never accepted twice).
- mfa_recovery_codes: single-use recovery codes, stored as SHA-256 only.
- one_time_tokens.purpose: add `mfa_login` (the short-lived state between the password
  step and the 2FA code step).

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-13 14:31:42
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0007"
down_revision: str | Sequence[str] | None = "0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TOKEN_PURPOSE_CHECK = "ck_one_time_tokens_tokenpurpose"
OLD_PURPOSES = ("verify_email", "reset_password", "change_email")
NEW_PURPOSES = (*OLD_PURPOSES, "mfa_login")


def _purpose_check(values: tuple[str, ...]) -> str:
    return "purpose IN (" + ", ".join(f"'{v}'" for v in values) + ")"


def upgrade() -> None:
    # ---- TOTP ----
    op.create_table(
        "mfa_recovery_codes",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("code_hash", sa.LargeBinary(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_mfa_recovery_codes_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_mfa_recovery_codes")),
        sa.UniqueConstraint("code_hash", name=op.f("uq_mfa_recovery_codes_code_hash")),
    )
    op.create_index(
        op.f("ix_mfa_recovery_codes_user_id"), "mfa_recovery_codes", ["user_id"], unique=False
    )
    op.add_column("mfa_totp", sa.Column("last_used_step", sa.BigInteger(), nullable=True))
    # op.f(): the name is final; don't apply the naming convention a second time.
    op.drop_constraint(op.f(TOKEN_PURPOSE_CHECK), "one_time_tokens", type_="check")
    op.create_check_constraint("tokenpurpose", "one_time_tokens", _purpose_check(NEW_PURPOSES))

    # ---- Changelog and notices ----
    op.add_column("data_changelog", sa.Column("entry_key", sa.String(length=64), nullable=True))
    op.create_unique_constraint(
        op.f("uq_data_changelog_entry_key"), "data_changelog", ["entry_key"]
    )
    op.add_column("notifications", sa.Column("dedupe_key", sa.String(length=100), nullable=True))
    op.create_unique_constraint(
        op.f("uq_notifications_user_id_dedupe_key"), "notifications", ["user_id", "dedupe_key"]
    )

    # ---- Data reports ----
    op.add_column(
        "data_reports", sa.Column("suggested_value", sa.String(length=500), nullable=True)
    )
    op.add_column("data_reports", sa.Column("source_url", sa.String(length=500), nullable=True))
    op.add_column(
        "data_reports", sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.create_check_constraint(
        "card_or_merchant", "data_reports", "(card_id IS NULL) <> (merchant_id IS NULL)"
    )
    op.create_index(
        "ix_data_reports_status_created", "data_reports", ["status", "created_at"], unique=False
    )

    # ---- Merchant reports and codings ----
    op.add_column(
        "merchant_reports", sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.create_index(
        "ix_merchant_reports_status_created",
        "merchant_reports",
        ["status", "created_at"],
        unique=False,
    )
    op.create_index(
        "uq_merchant_reports_open_per_user",
        "merchant_reports",
        ["user_id", "merchant_id", "card_id"],
        unique=True,
        postgresql_where=sa.text("status = 'open'"),
    )
    op.create_check_constraint(
        "report_count_non_negative", "merchant_card_codings", "report_count >= 0"
    )
    op.create_index(
        "uq_merchant_card_codings_card",
        "merchant_card_codings",
        ["merchant_id", "card_id", "observed_category_id"],
        unique=True,
        postgresql_where=sa.text("card_id IS NOT NULL"),
    )
    op.create_index(
        "uq_merchant_card_codings_network",
        "merchant_card_codings",
        ["merchant_id", "network_id", "observed_category_id"],
        unique=True,
        postgresql_where=sa.text("network_id IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("uq_merchant_card_codings_network", table_name="merchant_card_codings")
    op.drop_index("uq_merchant_card_codings_card", table_name="merchant_card_codings")
    op.drop_constraint(
        op.f("ck_merchant_card_codings_report_count_non_negative"),
        "merchant_card_codings",
        type_="check",
    )
    op.drop_index("uq_merchant_reports_open_per_user", table_name="merchant_reports")
    op.drop_index("ix_merchant_reports_status_created", table_name="merchant_reports")
    op.drop_column("merchant_reports", "resolved_at")

    op.drop_index("ix_data_reports_status_created", table_name="data_reports")
    op.drop_constraint(op.f("ck_data_reports_card_or_merchant"), "data_reports", type_="check")
    op.drop_column("data_reports", "resolved_at")
    op.drop_column("data_reports", "source_url")
    op.drop_column("data_reports", "suggested_value")

    op.drop_constraint(op.f("uq_notifications_user_id_dedupe_key"), "notifications", type_="unique")
    op.drop_column("notifications", "dedupe_key")
    op.drop_constraint(op.f("uq_data_changelog_entry_key"), "data_changelog", type_="unique")
    op.drop_column("data_changelog", "entry_key")

    op.execute("DELETE FROM one_time_tokens WHERE purpose = 'mfa_login'")
    op.drop_constraint(op.f(TOKEN_PURPOSE_CHECK), "one_time_tokens", type_="check")
    op.create_check_constraint("tokenpurpose", "one_time_tokens", _purpose_check(OLD_PURPOSES))
    op.drop_column("mfa_totp", "last_used_step")
    op.drop_index(op.f("ix_mfa_recovery_codes_user_id"), table_name="mfa_recovery_codes")
    op.drop_table("mfa_recovery_codes")
