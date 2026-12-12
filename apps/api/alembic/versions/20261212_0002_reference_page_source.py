"""data_sources.kind: add reference_page

Card verification sometimes needs a non-issuer page for a detail the issuer page didn't
render (e.g. a welcome offer filled in by script). Those sources are stored as
`reference_page`, never mislabelled as issuer pages.

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-12 20:40:00
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0002"
down_revision: str | Sequence[str] | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CONSTRAINT = "ck_data_sources_datasourcekind"
OLD = ("issuer_page", "upstream_dataset", "press_release", "user_report")
NEW = (*OLD, "reference_page")


def _check(values: tuple[str, ...]) -> str:
    return "kind IN (" + ", ".join(f"'{v}'" for v in values) + ")"


def upgrade() -> None:
    # op.f(): the name is final; don't apply the naming convention a second time.
    op.drop_constraint(op.f(CONSTRAINT), "data_sources", type_="check")
    op.create_check_constraint("datasourcekind", "data_sources", _check(NEW))


def downgrade() -> None:
    op.execute("DELETE FROM data_sources WHERE kind = 'reference_page'")
    # op.f(): the name is final; don't apply the naming convention a second time.
    op.drop_constraint(op.f(CONSTRAINT), "data_sources", type_="check")
    op.create_check_constraint("datasourcekind", "data_sources", _check(OLD))
