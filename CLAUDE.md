# CLAUDE.md

**Source of truth: [docs/PROJECT_BRIEF.md](docs/PROJECT_BRIEF.md).** Read it before making product or architecture decisions. If something is ambiguous, ask; don't guess. Current status lives in [docs/PROGRESS.md](docs/PROGRESS.md).

## Hard rules (brief Section 2, summarized)

- No bank/card account linking (no Plaid, MX, Finicity, scraping, or issuer logins).
- Never store card numbers, last-4 digits, CVVs, expiration dates, or account numbers. **There is no `last4` field anywhere.** Credit score is stored as a range only.
- No referral, affiliate, or tracking links. No issuer card art or logos; we use generic gradient card visuals.
- Disclaimers: "Not financial advice", "Card terms change. Verify with the issuer before applying.", and a "Last verified" badge on every card.
- Third-party data is credited per its license. Never use `cwasley/earnrate` (CC BY-NC) or `fuermosi777/rewards` (no license).
- Never commit secrets. They go in git-ignored `.env`; `.env.example` is committed.

## Workflow

- Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `test:`, `refactor:`), small and focused. Commit directly on `main`. **Never open pull requests** (here or upstream).
- Ask before anything destructive: dropping databases, deleting folders, force-pushing, rewriting history.
- Use the latest stable versions of tools and libraries, and check compatibility before upgrading.
- At the end of a phase, update `docs/PROGRESS.md`.

## Layout

- `apps/api`: FastAPI (Python, uv). `domain/` is the pure rewards engine: no DB, no I/O, mypy strict.
- `apps/web`: Next.js. `apps/mobile`: Expo.
- `packages/api-client`: GENERATED from the API's OpenAPI. Don't hand-edit generated files.
- `packages/shared`: pure display logic shared by web and mobile (formatting, card looks, earn/bonus text, planner and tracker helpers). No React, DOM or network.
- `packages/design-tokens`, `packages/config`.
- `card-data/`: card database source of truth (YAML). `tools/carddata`: Typer CLI.
- `infra/docker-compose.yml`: Postgres, Redis, Mailpit.

## Conventions

- Money is integer cents (`*_cents`). Rates are `Decimal`/`NUMERIC`, never floats.
- Every user-owned query goes through a repository that requires `user_id`.
- Python: ruff + mypy; type hints everywhere; no business logic in routers.
- TS: strict, no `any`; use generated API types only.
- API JSON stays snake_case.
- Every bug fix gets a test; every engine change runs the golden scenarios.

## Commands (from the repo root)

Full run/test/device guide: [docs/RUNNING.md](docs/RUNNING.md).

- First run: `pnpm install`, `uv sync --all-packages`, `pnpm env:init`, `pnpm db:up`, `pnpm db:migrate`, `pnpm db:seed`.
- Daily: `pnpm dev` (api + worker + web), `pnpm dev:mobile` (Expo), `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm format`.
- API client: `pnpm gen:client` after any API change; `pnpm gen:client:check` must pass. Design tokens: edit `packages/design-tokens/src/index.ts`, then `pnpm --filter @rp/design-tokens build:css`.
- DB: `pnpm db:up|db:down|db:ps`, `pnpm db:reset --yes` (destructive), `pnpm db:migrate`, `pnpm db:seed`. New migration: `pnpm --filter @rp/api db:revision "message"`.
- Card data (from `tools/carddata`): `uv run carddata fetch --all | import <source> | reconcile | review <slug> | validate | build | seed [--include-drafts] | notices | sync`. Root: `pnpm data:validate|data:build|data:seed`. Never hand-edit `review/`, `schema/` or the generated notices sections. Edit a draft only to apply issuer-verified values right before `carddata review` (see DATA_PIPELINE.md "Verifying a card"), and log every source discrepancy and your choice in docs/DATA_DECISIONS.md. See docs/DATA_PIPELINE.md.
- DB tests use the `rewards_test` database. They skip when Postgres is down unless `REQUIRE_DB=1`.
