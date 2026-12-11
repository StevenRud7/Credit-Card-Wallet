# Architecture (short)

See [PROJECT_BRIEF.md](PROJECT_BRIEF.md) for the full specification. This page is the 2-minute overview.

```
          ┌──────────── apps/web (Next.js) ─────────────┐
          │                                             │
 users ──▶│      packages/api-client (generated)        │──▶ apps/api (FastAPI)
          │                                             │       │
          └──────────── apps/mobile (Expo) ─────────────┘       ├─ domain/   pure rewards engine
                                                                ├─ services/ load → domain → persist
                                                                ├─ repositories/ (always user-scoped)
                                                                ├─ auth/ (dev_local | accounts)
                                                                └─ workers/ (ARQ + Redis)
                                                                        │
                                                          PostgreSQL (Docker locally, Neon in prod)
                                                                        ▲
 card-data/*.yaml ──(tools/carddata: validate → build → seed)───────────┘
```

## Key boundaries

- **Domain engine** (`apps/api/src/app/domain`) is pure Python. It gets plain dataclasses and returns results, and never imports db/api code. It is the most heavily tested code in the repo (unit, property, and golden scenarios).
- **Repositories** are the only DB access for user data. A base class requires `user_id`, so cross-user reads can't happen by accident.
- **Auth** sits behind an `AuthProvider` interface. `dev_local` signs everyone in as a seeded user (and refuses to run in staging/production). `accounts` implements real sessions. Both use the same `user_id` schema, so switching modes needs no data migration.
- **Card data** is edited as YAML in git, validated by the `carddata` CLI, and seeded into Postgres. Catalog rows are effective-dated and never overwritten.
- **Charts:** the backend returns chart-ready series. Web (Recharts via shadcn) and mobile (Victory Native XL) only render them.
- **API contract:** FastAPI's OpenAPI → `packages/api-client` (openapi-typescript + openapi-fetch). CI fails if the client is out of date.
- **Hosting-neutral:** Docker images and env-based config, with no vendor-specific code.

## Decisions

Architecture decision records live in [adr/](adr/).
