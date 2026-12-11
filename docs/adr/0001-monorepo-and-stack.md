# ADR 0001: Monorepo and stack

- **Status:** Accepted
- **Date:** 2026-12-11

## Context

The product has a Python backend (rewards engine, API, workers, data tooling) and two TypeScript clients (Next.js web, Expo mobile) that share an API contract and design tokens. One person develops it, on Windows, macOS, or Linux.

## Decision

- **One repo.** JavaScript uses **pnpm workspaces + Turborepo**; Python uses a **uv workspace** (members `apps/api`, `tools/carddata`).
- Python packages are exposed to Turborepo through thin `package.json` wrappers that call `uv run …`, so `pnpm dev|test|lint|typecheck` covers both languages from the root.
- Backend: FastAPI + Pydantic v2 + SQLAlchemy 2.0 async (asyncpg) + Alembic. Jobs: ARQ + Redis. Database: PostgreSQL (Docker locally, Neon later).
- Web: Next.js App Router + Tailwind + shadcn/ui; charts with Recharts through shadcn's chart component.
- Mobile: Expo + Expo Router; charts with Victory Native XL (Skia).
- One typed client for both apps, generated from OpenAPI (openapi-typescript + openapi-fetch).
- Root helper scripts are Node `.mjs` files, not shell scripts, so they run on every OS.

The full rationale, including why other chart libraries were rejected, is in PROJECT_BRIEF.md Section 5.

## Consequences

- Contributors need Node ≥ 22, pnpm, uv, and Docker.
- On Windows, `corepack enable` needs admin rights. pnpm can be installed through winget/npm instead; the `packageManager` field still pins the version.
- Two lockfiles (`pnpm-lock.yaml`, `uv.lock`), both committed.
