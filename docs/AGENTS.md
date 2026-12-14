# Working guide for parallel agents

Read this, `CLAUDE.md`, and the brief sections your task names. The lead (the main session) reviews and merges your work; you work in your own git worktree on a temporary local branch.

## Setup

1. Copy `.env` from the main checkout (`C:\Users\Steven\Desktop\Programs\Credit Wallet\.env`) into your worktree root. It is git-ignored; never commit it.
2. `pnpm install` and `uv sync --all-packages`.
3. Docker services (Postgres, Redis, Mailpit) are already running. Never start, stop, pause, reset or drop anything. If they're unreachable, say so in your report; don't work around it.

## Shell (Windows)

- PowerShell: start every command with `$env:Path = [Environment]::GetEnvironmentVariable('Path','User') + ';' + [Environment]::GetEnvironmentVariable('Path','Machine')`.
- Git Bash heredocs break on apostrophes: use the Write/Edit tools, or write helper scripts to files and run them with `python -I`.
- Never run Python with the current directory inside `apps/api/src/app/domain` (`types.py` shadows the standard library).

## Your test database

Use only the one the lead gave you:

```powershell
$env:TEST_DATABASE_URL = 'postgresql+asyncpg://rp:rp_dev_password@127.0.0.1:5432/rewards_test_<you>'
$env:REQUIRE_DB = '1'
```

Turbo passes these two variables to `pnpm test`. Never use `rewards` (dev data) or `rewards_test` (the lead's).

## Boundaries

- Edit only the files your task lists. If you need something else, describe it in your report.
- Shared files: `apps/api/src/app/models/__init__.py`, `apps/api/src/app/api/v1/__init__.py`, `apps/web/src/components/site-header.tsx` and the account menu. Make only small additive edits, and list them in your report.
- Migrations: use only the revision number the lead reserved for you, named `YYYYMMDD_NNNN_<slug>.py` with `revision = "NNNN"`.
- Generated API client: regenerate it (`pnpm gen:client`) so your web code typechecks; the lead regenerates again at merge.
- Never edit `docs/PROGRESS.md`, `docs/RUNNING.md`, `README.md`, `docs/SECURITY.md`, `docs/PROJECT_BRIEF.md`, `CLAUDE.md` or this file. Put suggested text in your report.

## Quality bar

- Follow `CLAUDE.md` conventions: integer cents, Decimal rates, user-scoped queries, no business logic in routers, the pure domain (mypy strict), TS strict with no `any`, generated API types only, snake_case JSON, plain user-facing text, accessible UI.
- Match the surrounding code's style and comment density.
- Every bug fix gets a test. Every engine change runs the golden scenarios. Hand-compute golden numbers and show the arithmetic in YAML comments. Never change existing golden expectations; report it instead.
- Card data: the issuer's site wins. Log every discrepancy and choice in `docs/DATA_DECISIONS.md`. No verifier names.

## Gates (all must pass before you report)

`pnpm format`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (with your DB env vars), `pnpm data:validate`, `pnpm gen:client:check` (if the API changed, after committing the client), `pnpm --filter @rp/web build` (if web changed), `pre-commit run --all-files`.

## Commits

Conventional Commits, small and focused, on your branch. Write each message to a file and use `git commit -F`. End every message with:

```
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
```

Never push, open a PR, or touch `main`. Before reporting, rebase onto `main` if the lead asks.

## Final report (your last message)

Keep it short and concrete:

- branch and commits
- what you built (endpoints, pages, modules)
- the migration's contents
- decisions and assumptions, with any deviation from the brief flagged
- what couldn't be verified
- edits to shared files
- suggested doc text (one short paragraph per doc)
