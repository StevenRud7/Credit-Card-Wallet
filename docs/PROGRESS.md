# Progress

## Phase 0: Foundation (in progress)

| Step                      | Status      |
| ------------------------- | ----------- |
| 1. Plan                   | ✅ Approved |
| 2. Repo init              | ✅ Done     |
| 3. Infra                  | ✅ Done     |
| 4. Backend skeleton       | ✅ Done     |
| 5. Database schema        | ✅ Done     |
| 6. Domain engine scaffold | ⏳ Next     |
| 7. API client generation  | —           |
| 8. Web skeleton           | —           |
| 9. Mobile skeleton        | —           |
| 10. Card data tooling     | —           |
| 11. First verified cards  | —           |
| 12. CI                    | —           |
| 13. Wrap-up               | —           |

### Decisions made during Phase 0

- LICENSE: All rights reserved (proprietary).
- Git: commit directly on `main`; no PRs. A GitHub remote will be added when provided.
- Placeholder name `rewards-planner`, npm scope `@rp/`.
- Toolchain (pinned at install time): pnpm 12.29.0, turbo 2.11.14, prettier 3.10.2, uv 0.13.14, Python 3.15.2 (all backend dependencies ship 3.15 wheels), gitleaks 8.30.x, pre-commit 4.7.0.
- Windows note: `corepack enable` needs admin rights, so pnpm was installed with winget instead. The `packageManager` field in `package.json` still pins the version.
- Local Postgres 19 (Neon supports 19; create the Neon project on v19 to match).
- Backend libraries (locked in `uv.lock`):
  - Web framework: FastAPI 0.167, Starlette 1.10, Pydantic 2.14.
  - Database: SQLAlchemy 2.1, asyncpg 0.32, Alembic 1.20.
  - Jobs: arq 0.28 (pins redis-py 5.3).
  - Crypto: argon2-cffi 25.1, cryptography 51.
  - Tooling: mypy 2.4, ruff 0.17, pytest 9.2.
- Password policy: 12–256 characters, and not on the SecLists 10k common-password list (MIT, credited in `THIRD_PARTY_NOTICES.md`).
- `user_emails` gets one column beyond the brief, `email_wrapped_key` (the envelope-wrapped data key). See `docs/SECURITY.md`.
- Request size limit uses our own middleware. FastAPI's built-in `max_body_size` answers with plain text and bypasses problem+json.
- **Schema (step 5):** all tables from Sections 7.1, 7.2 and 7.3 (P1 and P2+, 51 in total) are in migration `0001`. No TODO tables remain.
- **Schema additions and renames vs. the brief** (all additive; see ADR 0002):
  - `user_id` is stored on child tables (rotating activations, choice selections, credit usage, bonus trackers, application history, planned cards). This enables composite same-user foreign keys.
  - `cap_groups.key` and `card_credits.key` hold the stable IDs from the YAML files.
  - `cards.priority` (top/normal) controls the re-verification cadence.
  - `data_status` is added on `reward_programs` and `issuer_rules`; `issuer_rules` also gets a `slug`.
  - `transactions.recurring_period`, with a unique `(recurring_id, recurring_period)`, makes recurring logging idempotent.
  - `credit_profiles.max_new_cards_per_year` stores the planner preference.
  - `application_history.issuer_id` covers cards that aren't in our catalog.
  - `signup_bonuses.reward` is split into `reward_points` and `reward_cents`, exactly one of which is set.
  - `data_changelog.date` is renamed `changed_on`.
- **Enums** are stored as VARCHAR with CHECK constraints rather than Postgres ENUM types, so adding a value later is a simple migration.
- **Effective dating** is enforced in the database: every effective-dated table has `CHECK (valid_to IS NULL OR valid_to > valid_from)`. Overlapping ranges are checked by `carddata validate` (step 10).
- `pnpm db:migrate` runs Alembic; `pnpm db:seed` creates the dev-local user. The dev user is an admin, with timezone America/New_York.

### Open questions

- Category taxonomy tweaks; default cents-per-point sources (step 10).
- TOTP MFA in Phase 1 or Phase 2.
