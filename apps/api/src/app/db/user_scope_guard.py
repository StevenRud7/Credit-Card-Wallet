"""Runtime guard: every ORM query touching a user-owned table must filter by user_id.

Installed on our Session class (see `engine.make_sessionmaker`). For each ORM SELECT,
UPDATE or DELETE, every user-owned table referenced by the statement must appear in a
`<table>.user_id = :param` (or `IN (...)`) comparison somewhere in the statement.
Otherwise `MissingUserScopeError` is raised before the query reaches the database.

Legitimate cross-user access (admin moderation, background jobs that fan out over all
users) must opt out explicitly and visibly:

    await session.execute(stmt, execution_options={SKIP_USER_SCOPE_CHECK: True})

Relationship lazy-loads and column loads are not checked: they start from an object that
was already loaded through a checked query.
"""

from __future__ import annotations

import operator
from functools import cache

from sqlalchemy import Table, event
from sqlalchemy.orm import ORMExecuteState, Session
from sqlalchemy.sql import operators, visitors
from sqlalchemy.sql.elements import BinaryExpression, BindParameter, ColumnElement

from app.db.mixins import UserOwnedMixin

SKIP_USER_SCOPE_CHECK = "skip_user_scope_check"
_USER_COLUMN = "user_id"
_ALLOWED_OPERATORS = {operator.eq, operators.eq, operators.in_op}


class MissingUserScopeError(RuntimeError):
    pass


def _all_subclasses(cls: type) -> tuple[type, ...]:
    out: list[type] = []
    stack: list[type] = list(cls.__subclasses__())
    while stack:
        sub = stack.pop()
        out.append(sub)
        stack.extend(sub.__subclasses__())
    return tuple(out)


@cache
def _tables_for(classes: tuple[type, ...]) -> frozenset[Table]:
    tables: set[Table] = set()
    for cls in classes:
        table = getattr(cls, "__table__", None)
        if isinstance(table, Table):
            tables.add(table)
    return frozenset(tables)


def _user_owned_tables() -> frozenset[Table]:
    """Tables of every mapped class that inherits UserOwnedMixin (cached per class set)."""
    return _tables_for(_all_subclasses(UserOwnedMixin))


def _base_table(obj: object) -> object:
    # Unwrap aliases/annotations down to the underlying Table.
    seen = 0
    while not isinstance(obj, Table) and hasattr(obj, "element") and seen < 10:
        obj = obj.element
        seen += 1
    return obj


def _referenced_tables(stmt: object) -> set[Table]:
    found: set[Table] = set()
    for element in visitors.iterate(stmt):  # type: ignore[arg-type]
        base = _base_table(element)
        if isinstance(base, Table):
            found.add(base)
    if hasattr(stmt, "get_final_froms"):
        for frm in stmt.get_final_froms():
            for element in visitors.iterate(frm):
                base = _base_table(element)
                if isinstance(base, Table):
                    found.add(base)
    return found


def _scoped_tables(stmt: object) -> set[Table]:
    """Tables that have a `user_id <op> :bound_param` comparison in the statement."""
    scoped: set[Table] = set()
    for element in visitors.iterate(stmt):  # type: ignore[arg-type]
        if not isinstance(element, BinaryExpression):
            continue
        if element.operator not in _ALLOWED_OPERATORS:
            continue
        for column, other in ((element.left, element.right), (element.right, element.left)):
            if not isinstance(column, ColumnElement) or getattr(column, "name", None) != (
                _USER_COLUMN
            ):
                continue
            # The other side must be a parameter (or a list of them), not another column:
            # `a.user_id = b.user_id` is a join condition, not a scope.
            if (
                isinstance(other, BindParameter)
                or (
                    hasattr(other, "clauses")
                    and all(isinstance(c, BindParameter) for c in other.clauses)
                )
                or (hasattr(other, "element") and isinstance(other.element, BindParameter))
            ):
                table = _base_table(getattr(column, "table", None))
                if isinstance(table, Table):
                    scoped.add(table)
    return scoped


def check_statement(state: ORMExecuteState) -> None:
    if state.execution_options.get(SKIP_USER_SCOPE_CHECK):
        return
    if state.is_relationship_load or state.is_column_load:
        return
    if not (state.is_select or state.is_update or state.is_delete):
        return
    owned = _user_owned_tables()
    touched = _referenced_tables(state.statement) & owned
    if not touched:
        return
    missing = touched - _scoped_tables(state.statement)
    if missing:
        names = ", ".join(sorted(t.name for t in missing))
        raise MissingUserScopeError(
            f"Query touches user-owned table(s) [{names}] without a user_id filter. "
            "Use a UserOwnedRepository, or pass "
            f"execution_options={{'{SKIP_USER_SCOPE_CHECK}': True}} for audited "
            "cross-user access."
        )


class GuardedSession(Session):
    """Session subclass that carries the user-scope guard."""


def install_user_scope_guard(session_class: type[Session] = GuardedSession) -> None:
    if not event.contains(session_class, "do_orm_execute", check_statement):
        event.listen(session_class, "do_orm_execute", check_statement)
