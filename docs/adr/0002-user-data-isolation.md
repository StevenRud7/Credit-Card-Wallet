# ADR 0002: User data isolation in three layers

- **Status:** Accepted
- **Date:** 2026-12-11

## Context

Every user-owned row must only ever be visible to its owner (PROJECT_BRIEF.md 7, 10.3). One forgotten `WHERE user_id = …` would leak financial behavior between users. We want that mistake to be hard to make and impossible to ship silently.

## Decision

Isolation is enforced in three independent layers:

1. **Repositories.** `UserOwnedRepository` requires a `user_id` and scopes every query to it. Ownership on insert comes from the repository, never from input. Another user's row reads as "not found", and the API returns 404.
2. **Runtime guard.** A `do_orm_execute` hook on our session class rejects any ORM SELECT/UPDATE/DELETE that touches a `UserOwnedMixin` table without a `<table>.user_id = :param` comparison.
   - It catches raw `select(...)` calls, `session.get()`, and join-only "scopes".
   - Legitimate cross-user work (admin queues, fan-out jobs) must pass `SKIP_USER_SCOPE_CHECK`, which is visible in code review.
3. **Database.** References between a user's own rows (member, wallet card, recurring bill, import batch) are **composite foreign keys** on `(user_id, id)`.
   - Postgres itself rejects a transaction that points at another user's card, even if layers 1–2 were bypassed.
   - Nullable references that should become NULL on delete use a plain `ON DELETE SET NULL` FK plus a `DEFERRABLE INITIALLY DEFERRED` composite FK. SQLAlchemy can't emit Postgres' `SET NULL (column)` form.

To make layer 3 possible, `user_id` is also stored on child tables that the brief keyed only by `user_card_id` or `member_id`: rotating activations, choice selections, credit usage, sign-up bonus trackers, application history, and planned cards.

Auth tables (`user_emails`, `sessions`, `password_credentials`, `one_time_tokens`, `mfa_totp`, `audit_events`) carry `user_id` but are not `UserOwnedMixin`. The auth layer looks them up by token hash or blind index before the caller is known, and nothing else may query them.

## Consequences

- A small per-query cost: the guard walks each statement's expression tree. That's negligible next to the database round trip.
- Admin and job code must opt out explicitly.
- Tests cover all three layers (`tests/db/test_user_scope_guard.py`, `tests/db/test_isolation.py`).
