"""Static checks over every model (no database needed)."""

from __future__ import annotations

import re

from sqlalchemy import CheckConstraint, Table

import app.models  # noqa: F401
from app.db.base import Base
from app.db.mixins import EffectiveDatedMixin, UserOwnedMixin

# Ground rule 2: these must never exist as columns anywhere.
FORBIDDEN_COLUMN = re.compile(
    r"last_?4|card_?number|\bpan\b|cvv|cvc|security_code|expir(y|ation)_?(date|month|year)|"
    r"account_?number|routing_?number|iban|ssn|social_security|credit_score$|^email$|^ip(_address)?$",
    re.IGNORECASE,
)


def _mapped_tables(mixin: type) -> list[Table]:
    tables = []
    for mapper in Base.registry.mappers:
        if issubclass(mapper.class_, mixin) and isinstance(mapper.local_table, Table):
            tables.append(mapper.local_table)
    return tables


def test_no_sensitive_financial_or_plaintext_identity_columns() -> None:
    offenders = [
        f"{table.name}.{column.name}"
        for table in Base.metadata.tables.values()
        for column in table.columns
        if FORBIDDEN_COLUMN.search(column.name)
    ]
    assert offenders == []


def test_effective_dated_tables_have_range_check() -> None:
    tables = _mapped_tables(EffectiveDatedMixin)
    assert tables, "expected effective-dated tables"
    for table in tables:
        names = {c.name for c in table.constraints if isinstance(c, CheckConstraint)}
        assert any(n and str(n).endswith("valid_range") for n in names), table.name


def test_user_owned_tables_have_indexed_cascading_user_id() -> None:
    tables = _mapped_tables(UserOwnedMixin)
    assert len(tables) >= 15
    for table in tables:
        column = table.c.user_id
        assert not column.nullable, table.name
        assert column.index, table.name
        (fk,) = [fk for fk in column.foreign_keys if fk.column.table.name == "users"]
        assert fk.ondelete == "CASCADE", table.name


def test_money_columns_are_bigint() -> None:
    for table in Base.metadata.tables.values():
        for column in table.columns:
            if column.name.endswith("_cents"):
                assert column.type.__class__.__name__ == "BigInteger", f"{table.name}.{column.name}"
