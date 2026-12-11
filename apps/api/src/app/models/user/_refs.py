"""Foreign keys between user-owned rows that also enforce "same user" in the database.

`owned_ref("transactions", "member_id", "household_members", on_delete="CASCADE")` makes
(user_id, member_id) reference household_members(user_id, id). A row can therefore never
point at another user's member/card/bill, even if application code has a bug.

For nullable references that should become NULL when the target is deleted, two
constraints are used (SQLAlchemy can't emit Postgres' `SET NULL (column)` form):
a simple FK (column -> target.id) ON DELETE SET NULL, plus the composite same-user FK,
DEFERRABLE INITIALLY DEFERRED. By commit time the SET NULL has run, and a NULL
component means the composite FK is not checked, so the delete succeeds.
"""

from __future__ import annotations

from typing import Literal

from sqlalchemy import ForeignKeyConstraint, UniqueConstraint


def owned_target(table: str) -> UniqueConstraint:
    """Required on every table that is the target of an `owned_ref`."""
    return UniqueConstraint("user_id", "id", name=f"uq_{table}_user_id_id")


def owned_ref(
    table: str,
    column: str,
    target: str,
    *,
    on_delete: Literal["CASCADE", "SET NULL", "RESTRICT"],
) -> tuple[ForeignKeyConstraint, ...]:
    if on_delete != "SET NULL":
        return (
            ForeignKeyConstraint(
                ["user_id", column],
                [f"{target}.user_id", f"{target}.id"],
                ondelete=on_delete,
                name=f"fk_{table}_{column}_same_user",
            ),
        )
    # Deferred to commit so it is checked only after the SET NULL action has run.
    composite = ForeignKeyConstraint(
        ["user_id", column],
        [f"{target}.user_id", f"{target}.id"],
        name=f"fk_{table}_{column}_same_user",
        deferrable=True,
        initially="DEFERRED",
    )
    simple = ForeignKeyConstraint(
        [column], [f"{target}.id"], ondelete="SET NULL", name=f"fk_{table}_{column}"
    )
    return (simple, composite)
