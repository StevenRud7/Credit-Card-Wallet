# PROJECT BRIEF — Credit Card Rewards Planner (working name; final name TBD)

## 0. Instructions for Claude Code (read first)

- This document is the **source of truth**. If something here conflicts with your defaults, follow this document. If something is ambiguous or missing, **ask me**. Don't guess on product decisions.
- Work in small, reviewable steps. Commit after each logical step using Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `test:`, `refactor:`). **Do not use pull requests anywhere.** Work on local branches or directly on `main` as I direct, and never open PRs, either in this repo or in any upstream repo.
- Use the **latest stable versions** of all tools and libraries at the time you install them, and check compatibility (especially Expo SDK ↔ React Native ↔ Victory Native/Skia/Reanimated, and Next.js ↔ React ↔ Recharts ↔ shadcn/ui). Don't pin to versions from memory. Look them up or let the package manager resolve them, then lock them.
- Never commit secrets. Every secret goes in `.env` files that are git-ignored, with a committed `.env.example`.
- Ask before running anything destructive (dropping databases, deleting folders, force-pushing, rewriting history).
- When you finish a phase, update `docs/PROGRESS.md` with what was done, what's next, and any open questions.

---

## 1. Product vision

A **quality-of-life web and mobile app** for people with multiple credit cards. Users enter which cards they hold (product only, never account details) and what they spend, and the app:

1. **Shows earned rewards vs. potential/missed rewards** across all their cards from all issuers (Chase, Amex, Capital One, Citi, etc.) on one platform.
2. **Tells them which card to use** for any merchant or category.
3. **Lets them explore new cards** and see how each would fit their current wallet: how much it overlaps with cards they already have, what new categories or reward programs it adds, and its net yearly value after fees.
4. **Recommends which card to get next and when**, based on card ages, credit score range, issuer application rules, spending, and plans such as an upcoming mortgage.
5. **Displays all cards and information neatly and in an organized way**, showing only what's relevant.

Spending is entered manually, with heavy automation to make entry fast: auto-categorization, recurring bills that log themselves every month, quick-add, CSV import parsed in the browser, and (later) receipt scanning.

---

## 2. Non-negotiable ground rules

These rules can't be broken without my explicit approval:

1. **No bank or card account linking of any kind.** No Plaid, MX, Finicity, screen scraping, or issuer logins. Bank linking is shelved indefinitely.
2. **No sensitive financial data.**
   - Never store card numbers, last-4 digits, CVVs, expiration dates, account numbers, or bank/issuer credentials. **There is no `last4` field anywhere.**
   - A user's card is stored only as: which **card product** it is (e.g., "Amex Gold"), open date, optional close date, status, optional product-change history, an optional nickname, and optional free-text notes.
   - Credit score is stored as a **range** (e.g., `740–799`), never an exact number.
3. **No referral, affiliate, or tracking links.** Recommendations are neutral. Card pages may link to the **issuer's public product page** with plain links (no affiliate parameters).
4. **No issuer card art or logos** from issuers or third-party datasets. Cards are displayed with **our own generated, generic card visuals**: a gradient chosen from a per-card `color` field, the card's name as text, and a network label as text.
5. **Disclaimers everywhere they matter:**
   - A global "Not financial advice" disclaimer, shown in the footer, on recommendation screens, and in onboarding.
   - "Card terms change. Verify with the issuer before applying." shown on every card detail and recommendation page.
   - A "Last verified: <date>" badge on every card.
6. **Privacy policy and terms pages** exist from Phase 1, as drafts clearly marked "DRAFT — requires legal review before launch".
7. **Data credits:** all third-party data is credited according to its license (see Section 9.6). Projects with no license or a non-commercial license are never used.

---

## 3. Decisions already made

| Topic | Decision |
|---|---|
| Market | **US cards only** to start. |
| Card types | **Personal cards only** for now. The schema must support business cards later (`card_kind` enum: `personal`, `business`) so a future "business wing" needs no redesign. Business cards are filtered out of the UI and recommendations for now. |
| Accounts | **Build full account infrastructure from day one, but run in "local dev mode" during development.** Every user-owned row has a `user_id`. In dev mode an `AUTH_MODE=dev_local` setting automatically signs everyone in as a seeded local user, so testing needs no login. Before deployment we switch to `AUTH_MODE=accounts` (sign-up/login screens turn on), and **no data migration is needed**. Both modes are built, tested, and selectable through config. |
| Monetization | **Free** for the first wave. A subscription or one-time purchase may come later, so add an `entitlements`/feature-flag layer now (everything enabled), so paid features can be gated later without refactoring. |
| Emails | Stored (needed for accounts, verification, password reset, and monthly reports), **with strict protection** (Section 10.2). |
| Statement/CSV import | Parsed **in the browser** (or on the phone). Only `date`, `merchant/description`, `amount`, and an optional category leave the device. Raw files are never uploaded or stored. |
| Receipt scanning | Later phase. Images are processed in memory and **discarded immediately**. Only extracted fields (merchant, date, total) are kept. |
| Hosting | **Not decided yet.** Keep everything hosting-neutral: Docker images for the API and workers, env-based config, no vendor-specific code. |
| Production database | **PostgreSQL on Neon.** Local development uses Docker Postgres by default; a Neon dev branch can be used by changing `DATABASE_URL`. |

---

## 4. Full feature list

Phase tags: **[P1]** = MVP, **[P2]** = planning and exploration, **[P3]** = mobile and quality of life, **[P4]** = engagement and later.

### 4.1 Core tracking
- [P1] Add cards to your wallet from the card catalog (search by name or issuer). Store open date, status, and optional nickname and notes.
- [P1] Log spending manually: date, amount, merchant (free text with autocomplete from the merchant catalog), category (auto-filled from the merchant, can be overridden), and which card was used.
- [P1] **Recurring bills and subscriptions** that log themselves monthly (or on another chosen frequency) through a background job. Flag any recurring bill charged to a card that earns only the base rate (1x) when a better card exists in the wallet.
- [P1] **Quick-add** for the user's most frequent merchants.
- [P1] Dashboard: rewards earned vs. missed (in dollars), by month, category, and card.
- [P2] CSV import from issuer exports, parsed in the browser. Column mapping UI, preview, duplicate detection. Digit sequences that look like card or account numbers are removed from descriptions before anything is sent.
- [P4] Receipt photo scanning (see Section 3).

### 4.2 Rewards and value
- [P1] **Cents-per-point values that users can edit.** Every reward program has a default value (from `valuations.yaml`), and users can override it per program. All rewards are shown in **dollars** using the effective value (the user's override, otherwise the default).
- [P1] **Category caps and rotating categories** handled correctly by the engine:
  - spending caps per period (month, quarter, calendar year, cardmember year), including caps shared across several categories
  - rotating quarterly categories that require activation, with a per-user "activated" flag for each quarter
  - "choose your category" cards
  - portal-only rates (earned only when booking through the issuer's travel portal)
  - merchant-specific rates and per-card category exclusions
- [P1] **Best-card lookup:** "Which card for Costco / dining / gas?" Considers caps already used this period, activation status, merchant coding, and exclusions.
- [P2] **Annual fee check per card:** yearly rewards + credits actually used − annual fee. Flag cards that don't earn their fee, and suggest downgrade paths (from `product_change_paths`) **before** the next fee posts. The fee date is calculated from the open date.
- [P2] **Credits and benefits tracker:** statement credits (e.g., Uber, dining, airline) with amount, frequency, reset type (calendar period vs. cardmember year), amount used, and next reset. Unused credits count toward "missed value".
- [P2] **Sign-up bonus tracker:** minimum spend, spend so far, deadline (from the open date plus the bonus window), days left, and a projection of whether the user's normal pace of spending will reach the minimum in time.
- [P2] **Merchant category lookup:** shows how a merchant is believed to be coded (its category), where that belief comes from, and how confident it is. Users can **report** how a merchant actually coded on a specific card. Reports go to an admin moderation queue, and accepted reports update merchant mappings.

### 4.3 Recommendations and planning
- [P2] **Card explorer:** browse and filter the catalog, see a full card detail page (earn rules, caps, credits, fee, sign-up bonus, transfer partners, issuer rules, last verified, sources).
- [P2] **Fit analysis for any candidate card:**
  - **overlap %**: the share of the user's spending where the candidate does *not* beat their current best card
  - **new value**: the categories and programs it adds
  - **marginal yearly value**: the extra rewards, minus the fee, plus a separate first-year line (sign-up bonus + realistically used credits)
- [P2] **"What if" simulator:** drag cards into or out of a hypothetical wallet. Yearly rewards, overlap, fees, and net value update live.
- [P2] **Ecosystem view:** shows reward programs whose points can be pooled (e.g., Chase Freedom cards' cash back becomes transferable Ultimate Rewards points when the wallet includes a Sapphire), and the extra value pooling creates.
- [P2] **Next-card planner:** a 12–24 month timeline recommending which card to get and **when**, taking into account:
  - issuer rules (stored as editable data, never hard-coded; Section 7.5)
  - card ages and average account age
  - recent applications/inquiries (entered by the user as counts or dates)
  - credit score range
  - whether the sign-up bonus minimum fits the user's normal spending
  - annual fee timing
  - **"Before your mortgage" mode:** the user enters an upcoming big loan (mortgage, auto) and date, and new-card suggestions pause for a configurable window before it.
- [P2] **Household mode (P2 = "player 2"):** a user can add household members (e.g., a partner). Each member has their own cards, 5/24 count, and plan. Members are *profiles inside one account*, not separate logins.

### 4.4 Quality of life (mobile)
- [P3] Expo mobile app with the core features.
- [P3] Siri / Google Assistant shortcut and home-screen widget: "Which card for Costco?"
- [P3] Push notifications: sign-up bonus deadlines, credits about to reset, annual fee coming up, rotating category activation reminders.

### 4.5 Engagement and growth
- [P4] **Monthly report** (in the app and by email): "You earned $X, missed $Y, and here's the one change worth the most money."
- [P4] **Achievements and streaks** for using the best card. Keep these light and optional.
- [P4] **Shareable "Wrapped"-style wallet card:** an image summary of yearly rewards, with no sensitive data on it.

### 4.6 Data quality features (visible to users)
- [P1] "Last verified" badge on every card.
- [P2] "Report outdated or incorrect data" button on every card and merchant, which feeds a moderation queue.
- [P2] Public **data changelog** ("Amex Gold dining rate changed on <date>"), plus in-app notices to users who hold an affected card.
- [P1] "Data sources & credits" page (Section 9.6).

### 4.7 Admin
- [P2] Admin role (a flag on the user). Admin pages in the web app for: the merchant report queue, the data report queue, and a read-only view of the card data review status. **The card data itself is edited through YAML files and the CLI (Section 9), not through a web UI.**

---

## 5. Tech stack (final)

| Layer | Choice | Notes |
|---|---|---|
| Monorepo (JS) | **pnpm workspaces + Turborepo** | |
| Monorepo (Python) | **uv** (workspace) | Python 3.13+ (latest stable that all dependencies support) |
| Backend API | **FastAPI** + **Pydantic v2** + **pydantic-settings** | Async |
| Database access | **SQLAlchemy 2.0 (async) + asyncpg**, migrations with **Alembic** | Prisma/Drizzle are **not** used: the backend is Python |
| Database | **PostgreSQL** (Docker locally; **Neon** for staging/production) | |
| Background jobs | **ARQ + Redis** | Recurring bills, reminders, monthly reports, data notices |
| Local email | **Mailpit** (Docker) | Catches all dev emails; no real sending in dev |
| Web | **Next.js (App Router) + TypeScript + Tailwind CSS + shadcn/ui** | TanStack Query, react-hook-form + zod |
| Web charts | **Recharts through shadcn/ui's chart component** | Uses theme tokens; code owned in-repo |
| Custom visuals | **Hand-built SVG + `d3-scale`/`d3-shape`/`d3-array`** | Overlap diagram and next-card timeline |
| Mobile | **React Native + Expo (Expo Router)** | TanStack Query |
| Mobile charts | **Victory Native (the Skia-based "XL" version)** + React Native Skia + Reanimated + Gesture Handler | |
| API client | **openapi-typescript + openapi-fetch**, generated from FastAPI's OpenAPI | One shared typed client for web and mobile |
| Card data tooling | Python CLI (**Typer**) + **PyYAML/ruamel.yaml** + Pydantic | See Section 9 |
| Python quality | **ruff** (lint + format), **mypy** (strict on `domain/`), **pytest**, **pytest-asyncio**, **httpx**, **hypothesis** for engine property tests | |
| JS quality | ESLint, Prettier, TypeScript strict, **Vitest** (web/unit), **Playwright** (web E2E, P2+), Jest/RNTL for mobile | |
| Secrets scanning | **gitleaks** in pre-commit and CI | |
| CI | GitHub Actions on push (lint, typecheck, test, data validation, generated-client drift check). **No PR workflows.** | |

**Chart decision (for the record):**
- Recharts through shadcn/ui is chosen because shadcn builds its chart components on Recharts, the component code is copied into our repo (no lock-in), and charts inherit our theme colors automatically.
- visx was rejected as too low-level. Nivo and Chart.js/ECharts were rejected because they theme differently from our Tailwind tokens, and Chart.js/ECharts are canvas-based (ECharts is also heavy). Tremor was rejected because it overlaps shadcn's design system. Victory on the web was rejected because Victory Native XL doesn't share the Victory web API, so there's no code-sharing gain.
- **Chart data shaping happens in the backend**: endpoints return chart-ready series, so the web (Recharts) and mobile (Victory Native) apps only draw them.

---

## 6. Repository structure

Create this structure. Adjust details if a tool requires it, and tell me what you changed and why.

```
/
├─ apps/
│  ├─ api/                         # FastAPI backend (Python, uv)
│  │  ├─ pyproject.toml
│  │  ├─ package.json              # thin wrapper so Turborepo can run api tasks (dev/test/lint)
│  │  ├─ alembic.ini
│  │  ├─ alembic/versions/
│  │  ├─ src/app/
│  │  │  ├─ main.py                # app factory, middleware, routers
│  │  │  ├─ config.py              # pydantic-settings (AUTH_MODE, DATABASE_URL, keys...)
│  │  │  ├─ db/                    # engine, session, base, mixins (timestamps, user-owned)
│  │  │  ├─ models/                # SQLAlchemy models: catalog/*.py, user/*.py, auth/*.py
│  │  │  ├─ schemas/               # Pydantic request/response models
│  │  │  ├─ api/v1/                # routers: health, auth, me, catalog, wallet, transactions,
│  │  │  │                         #   recurring, rewards, recommendations, planner, household,
│  │  │  │                         #   merchants, reports, admin, meta (attributions, disclaimers)
│  │  │  ├─ domain/                # PURE rewards engine: no DB, no I/O, fully unit-tested
│  │  │  │  ├─ valuation.py
│  │  │  │  ├─ earn.py             # effective rate, caps, rotating, exclusions, portal-only
│  │  │  │  ├─ scoring.py          # earned vs. optimal vs. missed per transaction
│  │  │  │  ├─ best_card.py
│  │  │  │  ├─ fees.py             # annual fee check
│  │  │  │  ├─ credits.py
│  │  │  │  ├─ signup_bonus.py
│  │  │  │  ├─ fit.py              # overlap %, new value, marginal value, what-if
│  │  │  │  ├─ ecosystem.py
│  │  │  │  └─ planner/            # issuer rule evaluators + timeline builder
│  │  │  ├─ services/              # orchestration: load data → call domain → persist
│  │  │  ├─ repositories/
│  │  │  ├─ auth/                  # providers: dev_local, accounts; sessions; password; email crypto
│  │  │  ├─ security/              # encryption, HMAC blind index, log redaction, rate limiting
│  │  │  ├─ workers/               # ARQ worker settings + jobs
│  │  │  └─ scripts/export_openapi.py
│  │  └─ tests/
│  │     ├─ domain/                # unit + property tests
│  │     ├─ golden/                # golden scenario vectors (YAML) + runner
│  │     └─ api/
│  ├─ web/                         # Next.js app
│  └─ mobile/                      # Expo app
├─ packages/
│  ├─ api-client/                  # GENERATED types + thin openapi-fetch wrapper (do not hand-edit generated files)
│  ├─ design-tokens/               # shared colors/spacing/typography + chart palette for web & mobile
│  └─ config/                      # shared tsconfig / eslint / prettier presets
├─ card-data/                      # THE CARD DATABASE SOURCE OF TRUTH (Section 9)
│  ├─ README.md
│  ├─ ATTRIBUTION.md
│  ├─ schema/                      # JSON Schemas generated from the Pydantic models
│  ├─ catalog/
│  │  ├─ issuers.yaml
│  │  ├─ networks.yaml
│  │  ├─ programs.yaml             # reward currencies/programs
│  │  ├─ valuations.yaml           # default cents-per-point per program (+ source, date)
│  │  ├─ categories.yaml           # our category taxonomy
│  │  ├─ issuer-rules.yaml
│  │  ├─ transfer-partners.yaml
│  │  ├─ product-change-paths.yaml
│  │  ├─ rotating/2026-Q4.yaml, 2027-Q1.yaml ...
│  │  ├─ merchants/*.yaml
│  │  └─ cards/<issuer>/<card-slug>.yaml   # one file per card
│  ├─ drafts/                      # importer output awaiting review (git-tracked)
│  ├─ review/                      # generated conflict/review reports
│  ├─ upstream/                    # fetched third-party snapshots (git-IGNORED except manifest)
│  │  └─ manifest.json             # source, repo URL, commit SHA, fetched_at, license, license hash
│  ├─ changelog.yaml               # user-facing data changelog entries
│  └─ dist/                        # built catalog.json (git-ignored; produced by `carddata build`)
├─ tools/
│  └─ carddata/                    # Python CLI package (uv workspace member)
├─ docs/
│  ├─ PROJECT_BRIEF.md             # this file
│  ├─ PROGRESS.md
│  ├─ ARCHITECTURE.md
│  ├─ DATA_PIPELINE.md
│  ├─ SECURITY.md
│  └─ adr/                         # short architecture decision records
├─ infra/
│  └─ docker-compose.yml           # postgres, redis, mailpit (+ optional api/worker containers)
├─ .github/workflows/ci.yml
├─ THIRD_PARTY_NOTICES.md
├─ LICENSE                         # ASK ME which license (or "All rights reserved") for our own code
├─ CLAUDE.md
├─ .env.example
├─ .gitignore
├─ .pre-commit-config.yaml
├─ package.json / pnpm-workspace.yaml / turbo.json
└─ pyproject.toml                  # uv workspace root (members: apps/api, tools/carddata)
```

**Monorepo notes:**
- Root scripts must work on macOS, Linux, and Windows. Use `pnpm` + `turbo` for everything. Python tasks are exposed through `apps/api/package.json` and `tools/carddata/package.json` wrapper scripts that call `uv run ...`.
- Expo in a pnpm monorepo: follow Expo's current monorepo guide. If Metro or native modules have trouble with pnpm's symlinks, set `node-linker=hoisted` in `.npmrc` and document why.
- Root commands to provide: `pnpm dev` (api + worker + web), `pnpm dev:mobile`, `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm gen:client`, `pnpm db:up` / `db:down` / `db:migrate` / `db:reset`, `pnpm data:validate`, `pnpm data:build`, `pnpm data:seed`.

---

## 7. Database schema (first version)

General conventions:
- Primary keys: UUID (v7 if available, otherwise v4). Catalog entities also have a stable human-readable `slug` (e.g., `chase-freedom-flex`).
- **Money is stored as integer cents** (`*_cents BIGINT`). **Rates and multipliers are `NUMERIC`** (Python `Decimal`), never floats. Basis points (`*_bps`) are used for percentage fees.
- All timestamps are `timestamptz` in UTC. Dates the user enters are `date`. Each user has a `timezone` setting.
- Every user-owned table has `user_id` (FK, indexed, `ON DELETE CASCADE`) plus `created_at`/`updated_at`. Repository methods **always** filter by the current user. Add a test that fails if any user-owned query is missing the user filter (e.g., a base repository that requires a `user_id`).
- **Catalog data is effective-dated.** Earn rules, caps, credits, sign-up bonuses, and fees have `valid_from` / `valid_to` (`valid_to` NULL = current). **Changes never overwrite old rows.** The old row is closed and a new row added, so past transactions are always scored with the rules that applied on their date.

### 7.1 Catalog tables (seeded from `card-data/`, read-only to users)
- `issuers` (slug, name, website)
- `networks` (slug, name)
- `reward_programs`
  - slug, name
  - kind: `cash` | `points` | `miles`
  - issuer_id (nullable for airline/hotel programs)
  - is_transferable
  - default_cpp (NUMERIC), cpp_source, cpp_updated_on
- `categories` (slug, name, parent_id, description). Starter taxonomy, refine with me:
  - dining, groceries, wholesale_clubs, superstores
  - gas, ev_charging, transit, rideshare
  - travel_general, airfare, hotels, car_rental, travel_portal
  - streaming, online_retail, drugstores, home_improvement, entertainment
  - utilities, phone_internet, insurance, rent_mortgage, education, healthcare
  - other
- `cards`
  - slug, name, issuer_id, network_id, program_id
  - card_kind (`personal`|`business`)
  - status (`available`|`closed_to_new_applicants`|`discontinued`)
  - color (hex, for our generic card visuals), public product URL
  - data_status (`draft`|`needs_review`|`verified`|`retired`), last_verified_on
- `card_fees` (card_id, annual_fee_cents, first_year_fee_cents, fx_fee_bps, valid_from, valid_to)
- `earn_rules`
  - card_id, base_or_bonus, multiplier
  - match_type (`category`|`merchant`|`portal`|`rotating`|`choice`), category_id / merchant_id
  - cap_group_id (nullable), requires_activation, portal_only
  - notes, valid_from, valid_to
- `cap_groups` (card_id, cap_amount_cents, period: `month`|`quarter`|`calendar_year`|`cardmember_year`, rate_after_cap, valid_from, valid_to). **One cap can be shared by several earn rules.**
- `card_category_exclusions` (card_id, category_id or merchant_id, note). For example, a card's "groceries" category excludes superstores and wholesale clubs.
- `rotating_calendars` (card_id, year, quarter, category_ids[] or merchant_ids[], cap_group_id, activation_start, activation_deadline)
- `choice_category_options` (card_id, allowed category_ids, change_frequency)
- `card_credits`
  - card_id, name, amount_cents
  - frequency (`monthly`|`quarterly`|`semiannual`|`annual`|`every_n_years`)
  - reset_basis (`calendar`|`cardmember_year`)
  - merchant/category matching hints, enrollment_required
  - valid_from, valid_to
- `signup_bonuses` (card_id, reward_amount (points or cents), program_id, min_spend_cents, window_days, extra conditions JSON, eligibility notes, valid_from, valid_to, is_public_offer)
- `transfer_partners` (from_program_id, to_program_id, ratio_from, ratio_to, valid_from, valid_to)
- `point_pooling_rules` (card_id, pools_into_program_id, requires_any_card_ids[]). Example: Freedom cash back becomes transferable UR points when the wallet has a Sapphire.
- `product_change_paths` (from_card_id, to_card_id, notes)
- `issuer_rules` (Section 7.5)
- `merchants` (slug, name, aliases[], default_category_id, confidence, source)
- `merchant_card_codings` (merchant_id, card_id or network_id, observed_category_id, report_count, status). This records how a merchant actually coded on a given card.
- `data_sources` (id, kind: `issuer_page`|`upstream_dataset`|`press_release`|`user_report`, url, title, retrieved_on)
- `field_provenance` (entity_type, entity_id, field, source_id, upstream_commit_sha, verified_on, verified_by)
- `data_attributions` (upstream name, repo URL, license, license URL, commit SHA used, what was used, modified: bool, notes). This table powers the credits page.
- `data_changelog` (date, card_id, summary, details)

### 7.2 Auth and account tables
- `users`
  - id, display_name, timezone
  - is_admin, is_dev_local_user
  - email_verified_at, created_at
  - status (`active`|`deleted_pending`)
- `user_emails` (user_id, **email_ciphertext** BYTEA, **email_nonce**, **email_key_version**, **email_blind_index** BYTEA UNIQUE). Kept in a separate table so most queries never touch email data.
- `password_credentials` (user_id, **argon2id** hash, updated_at)
- `sessions` (id, user_id, **token_hash** (SHA-256 of an opaque random token), created_at, last_used_at, expires_at, revoked_at, user_agent_summary, client_kind `web`|`mobile`)
- `one_time_tokens` (user_id, purpose `verify_email`|`reset_password`|`change_email`, token_hash, expires_at, used_at)
- `mfa_totp` (user_id, secret encrypted with the same envelope scheme, enabled_at). Build in P1 or P2, but optional for users.
- `audit_events` (user_id nullable, event type, created_at, minimal metadata). **No email or IP stored in plain text.** If IPs are needed for rate limiting, keep them in Redis only, with a short time-to-live.
- `entitlements` (user_id, feature_key, source, expires_at). Everything is enabled by default for now.

### 7.3 User data tables
- `household_members` (user_id, name, is_primary). Every user gets one primary member automatically.
- `user_cards`
  - user_id, member_id, card_id
  - opened_on, closed_on
  - status (`open`|`closed`|`product_changed`), product_changed_from_user_card_id
  - nickname, notes
  - counts_toward_524 (default true; editable for authorized-user cards)
  - **Never any account or card numbers.**
- `user_program_valuations` (user_id, program_id, cpp). These are the user's overrides.
- `rotating_activations` (user_card_id, year, quarter, activated_on)
- `choice_category_selections` (user_card_id, category_id, valid_from, valid_to)
- `transactions`
  - user_id, member_id, user_card_id (nullable for "unknown card")
  - occurred_on, amount_cents (negative = refund)
  - merchant_id (nullable), merchant_text, category_id, category_source (`merchant`|`user`|`import_rule`)
  - source (`manual`|`recurring`|`csv`|`receipt`|`quick_add`), recurring_id, import_batch_id, note
- `recurring_expenses` (user_id, member_id, user_card_id, merchant, category_id, amount_cents, frequency, day_of_month / anchor date, next_run_on, active)
- `quick_add_presets` (user_id, merchant, category_id, default_user_card_id, default_amount_cents)
- `import_batches` (user_id, created_at, row_count, source_label). This is metadata only; the raw file is never stored.
- `credit_usage` (user_card_id, card_credit_id, period_start, period_end, amount_used_cents)
- `signup_bonus_trackers` (user_card_id, signup_bonus_id, started_on, deadline_on, spend_counted_cents, status)
- `credit_profiles` (user_id, member_id, score_range enum, recent_inquiries_6mo, recent_inquiries_12mo, upcoming_loan_type, upcoming_loan_date, pause_months_before_loan)
- `application_history` (member_id, card_id or free text, applied_on, result `approved`|`denied`|`pending`). Used by the planner for velocity rules.
- `planned_cards` (member_id, card_id, target_month, reason, status)
- `merchant_reports` (user_id, merchant text/id, card_id, observed category, observed multiplier, occurred_on, note, status, moderator notes)
- `data_reports` (user_id, card_id, field, description, status)
- `notifications` (user_id, kind, payload JSON, read_at)
- `monthly_reports` (user_id, month, computed JSON, emailed_at)
- `achievements` (user_id, key, earned_at)
- `user_settings` (user_id, theme, email_reports_enabled, notification preferences)

### 7.4 Migrations
- The first Alembic migration creates all P1 tables. P2+ tables can be added in later migrations, but **design the P1 tables so P2+ tables can be added without changing them.**
- Seed data: a dev-local user + primary household member, and (after the data pipeline runs) the catalog.

### 7.5 Issuer rules as data
`issuer_rules` (and `card-data/catalog/issuer-rules.yaml`) hold:
- id, issuer_id, name
- rule_type (`max_new_accounts_in_window`, `bonus_once_per_lifetime`, `bonus_cooldown_months`, `application_velocity`, `max_open_cards`, `custom`)
- params JSON
- scope (which cards or families it applies to)
- confidence (`official`|`widely_reported`|`anecdotal`), source_ids, last_reviewed_on
- user-facing explanation

Starter entries. **I have to verify each one against current sources before it is marked verified:**
- Chase **5/24**: generally no approval if the applicant opened 5+ personal cards (from any issuer) in the past 24 months. Confidence: widely reported.
- Amex **once-per-lifetime** sign-up bonus language on many cards (check the current offer wording, which has changed over time).
- Citi **48-month** sign-up bonus rule on some card families (check current wording per card).
- Capital One: roughly **one new card per ~6 months** pattern. Confidence: anecdotal/widely reported.

The planner evaluates rules through a **registry of rule-type evaluators** in `domain/planner/`. Adding a new rule type = adding one evaluator + tests. **Never hard-code issuer logic inside the planner.**

---

## 8. Rewards engine (`apps/api/src/app/domain/`)

**Pure Python** with no database or network access. It takes plain data classes (built from database rows by the services layer) and returns results. It is the heart of the app and must be the most heavily tested code.

Required behavior:
1. **Effective value:** `cpp = user_override ?? program.default_cpp`. Results are always available in points *and* dollars.
2. **Effective rate** for (card, transaction): pick the rules valid on the transaction date. Precedence: merchant-specific > portal > rotating/choice (if activated/selected) > category > base. Apply exclusions (an exclusion wins unless a more specific merchant rule names the spend).
3. **Caps:** track cap usage per cap group per period (month, quarter, calendar year, **cardmember year from the open date**). Spending beyond the cap earns `rate_after_cap`. A single transaction that crosses a cap is split.
4. **Point pooling:** if the wallet (or household, if pooling is allowed) contains a qualifying card, the card earns in the pooled program's currency and value.
5. **Scoring:** for each transaction compute earned (card used), optimal (best card in the user's wallet *at that date*, taking into account cards opened/closed and caps used up in order), and missed = optimal − earned. Refunds reverse earnings.
6. **Best card now:** for a merchant/category, rank the wallet's cards by current effective value, taking into account cap usage so far this period, activation, and exclusions. Return the reasons ("5x, activated, $420 of $1,500 cap left").
7. **Annual fee check:** over the last 12 months (or cardmember year): rewards earned on this card **beyond what the next-best card would have earned** + credits used − annual fee. Also report the simple version (total rewards + credits − fee). Fee due date = open-date anniversary. Suggest downgrades from `product_change_paths`.
8. **Credits:** current period, amount used, amount left, next reset.
9. **Sign-up bonus:** deadline, progress, required daily/monthly pace vs. the user's average pace, and an on-track/at-risk flag.
10. **Fit analysis (candidate card vs. wallet)** using the user's last 12 months of spending, or a spending profile they enter:
    - overlap % (spending-weighted share of categories where the candidate doesn't beat the current best)
    - new categories, new programs, pooling unlocks
    - steady-state yearly marginal value (cap-aware) − annual fee
    - first-year extras (sign-up bonus value + expected credit usage at a user-adjustable usage %)
11. **What-if:** the same as fit analysis for any set of added or removed cards. Must be fast (< 200 ms for typical wallets) for live updates.
12. **Planner:** produce a month-by-month schedule for the next 12–24 months:
    - candidates ranked by marginal value
    - filtered by issuer rule evaluators for *each household member*
    - respects the mortgage/loan pause, the score range, and a user preference for max new cards per year
    - spacing between applications
    - checks that the sign-up bonus minimum is reachable with projected spending
    - every recommendation comes with a plain-language "why" and "why not now" for blocked cards

**Testing requirements:**
- Unit tests for every module.
- **Golden scenarios** in `tests/golden/*.yaml` (wallet + transactions + date → expected earned/missed/best-card output). Required starter cases:
  - rotating 5% with cap crossing mid-transaction, activated vs. not activated
  - cardmember-year cap reset
  - exclusion (groceries at a superstore)
  - pooling unlock
  - a rule change mid-year (effective dating)
  - a refund
  - a 5/24 block
  - mortgage pause
- Property tests (hypothesis): missed ≥ 0, optimal ≥ earned, totals add up, results don't depend on transaction input order.
- The golden scenarios also run in `carddata validate`, so **no data change can merge if it breaks the engine's expectations**.

---

## 9. Card database: sources, pipeline, and credits

### 9.1 Strategy
- **Own data, hand-curated and verified by me (option B), plus moderated user reports (option D).**
- Third-party open datasets are used only as **draft input** to speed up initial entry. **Nothing from upstream goes live unverified.**
- No scraping of issuer websites. Issuer pages are read by me when verifying, and their URLs are recorded as sources.
- **No pull requests to upstream projects.** We give credit through notices (Section 9.6).

### 9.2 Approved upstream datasets (checked December 11, 2026; re-check licenses at fetch time)

| Source | Use it for | License | Obligations |
|---|---|---|---|
| `github.com/thedavidweng/opencard-db` | **Primary base:** US card records (fees, foreign transaction fees, rewards, sign-up bonuses, benefits) | Code MIT; **data CC BY 4.0** (`LICENSE-DATA`) | Credit the project with a link to it and the license, and **state that we modified the data** |
| `github.com/andenacitelli/credit-card-bonuses-api` | **Sign-up bonuses**, bonus history, fees, credits (`exports/data.json`) | MIT | Keep the copyright + MIT license notice |
| `github.com/tiepnv2508/us-credit-card-benefits` | **Recurring credits/perks** + statement-credit match keywords | MIT | Keep the copyright + MIT license notice |
| `github.com/WeiqiZhou2002/cardfacts` | Optional cross-check for fees/earn rates/credits (small: ~30 cards) | MIT | Keep the notice if used |
| `github.com/lalit10/card-data` | Optional reference for earn-rule structure, cents-per-point, transfer partners (stale since Oct 2026) | MIT | Keep the notice if used |
| `github.com/nathanielnoyd/open-credit-card-benefits` | **Design reference only** (spec + engine ideas). Its README says not to rely on its data for actual terms | Code Apache-2.0; data CC BY 4.0 | Credit it if any idea is adapted in a substantial way; don't import its catalog as data |

**Excluded. Never import, copy, or adapt their data:**
- `github.com/cwasley/earnrate`: its data is **CC BY-NC 4.0** (non-commercial). We may charge later, so it's off-limits.
- `github.com/fuermosi777/rewards`: **no license**, so all rights are reserved by the author.
- **Any card images or logos** from any repo, including ones whose licenses would allow it (ground rule 4).

**Known data-quality issue to expect:** the sources disagree in places. For example, opencard-db lists a 3% foreign transaction fee for the Chase Freedom Flex while another dataset lists 0%. Treat every import as a **draft**, and send conflicts to review.

### 9.3 Card YAML format (`card-data/catalog/cards/<issuer>/<slug>.yaml`)
Define it as a **Pydantic model in `tools/carddata`** (single source of truth), and generate JSON Schema into `card-data/schema/`. Example of the intended shape (adjust field names to match Section 7):

```yaml
slug: chase-freedom-flex
name: Chase Freedom Flex
issuer: chase
network: mastercard
card_kind: personal
program: chase-ur-cash          # pools into chase-ur when the wallet has a qualifying card
color: "#22314f"
status: available
data_status: needs_review       # draft | needs_review | verified | retired
last_verified_on: null
public_url: https://...          # issuer product page, no tracking parameters
fees:
  - annual_fee_cents: 0
    fx_fee_bps: 300              # VERIFY: sources conflict
    valid_from: 2020-09-15
earn:
  - match: { type: rotating }
    multiplier: 5
    cap_group: five-pct-quarterly
    requires_activation: true
    valid_from: 2020-09-15
  - match: { type: category, category: dining }
    multiplier: 3
    valid_from: 2020-09-15
  - match: { type: base }
    multiplier: 1
    valid_from: 2020-09-15
cap_groups:
  - id: five-pct-quarterly
    amount_cents: 150000
    period: quarter
    rate_after_cap: 1
exclusions: []
credits: []
signup_bonuses:
  - reward: { cents: 20000 }
    min_spend_cents: 50000
    window_days: 90
    valid_from: 2026-01-01
pooling:
  - pools_into: chase-ur
    requires_any: [chase-sapphire-preferred, chase-sapphire-reserve]
provenance:                      # field-level, written by importers and the review tool
  fees[0].fx_fee_bps: { source: opencard-db@<sha>, verified_on: null }
sources:
  - https://...
```

### 9.4 The `carddata` CLI (`tools/carddata`, Typer)
Commands to build in Phase 0/1:

1. **`carddata fetch [--source NAME|--all]`**
   - Shallow-clones/downloads each approved upstream into `card-data/upstream/<name>/` (git-ignored).
   - Records repo URL, **commit SHA**, fetch time, license file path, and **license file SHA-256** in `card-data/upstream/manifest.json` (this file IS committed).
   - **Fails loudly** if a license file changed since the last fetch, or if a source's license isn't on the allow-list. Never copies image files.
2. **`carddata import <source>`**
   - One adapter per source (`opencard`, `bonuses`, `benefits`, optional `cardfacts`).
   - Filters to **US personal cards** (keeps business cards out of the catalog for now, but adapters must already handle `card_kind`).
   - Maps upstream fields to our schema and writes/merges into `card-data/drafts/<issuer>/<slug>.yaml`, with **field-level provenance** (`source@sha`).
   - Maps upstream categories to our taxonomy through `tools/carddata/mappings/<source>.yaml`. Unmapped values go to a report and are not guessed.
   - Never overwrites a `verified` card in `catalog/`. It only proposes changes in `drafts/`.
3. **`carddata reconcile`**
   - Matches the same card across sources (slug, issuer + normalized name; a manual alias map in `mappings/card-aliases.yaml`).
   - Compares field by field. Conflicts (e.g., different fees or foreign transaction fees) become `needs_review` items.
   - Writes `card-data/review/REVIEW.md` (+ JSON) listing every conflict, missing field, and unmapped category, with the upstream values side by side.
4. **`carddata review [<slug>]`**
   - Interactive terminal tool: shows the draft vs. the current catalog vs. upstream values.
   - Lets me accept, edit, or skip each field, then asks for the **issuer source URL** and marks `verified_on = today`, `verified_by = <my name>`.
   - Moves the accepted card from `drafts/` into `catalog/cards/` with `data_status: verified`.
   - If a verified field changed, it closes the old effective-dated entry, adds the new one, and appends to `changelog.yaml`.
5. **`carddata validate`**
   - Pydantic validation of every file; referential integrity (issuers, programs, categories, merchants, cap groups exist); no overlapping effective-date ranges.
   - No `data_status: verified` without `last_verified_on` and at least one issuer source.
   - No image files, no URLs with tracking/affiliate parameters (reject `utm_`, `ref=`, `aff`, known affiliate domains).
   - Runs the **golden engine scenarios**.
6. **`carddata build`**: compiles the catalog into `card-data/dist/catalog.json` (+ an attributions block).
7. **`carddata seed [--include-drafts]`**
   - Idempotent upsert into Postgres. By default only `verified` cards (plus `needs_review` in dev with `--include-drafts`; drafts are marked so in the UI).
   - Effective-dated rows are inserted, never overwritten.
   - Also seeds `data_attributions` from the manifest + `ATTRIBUTION.md` metadata.
8. **`carddata sync`** (weekly; can run as a scheduled job or by hand):
   - fetch → import → reconcile against the previous snapshot
   - writes a **"what changed upstream" review list**
   - **never publishes anything automatically**
9. **`carddata report-stale --days 90`**: lists verified cards not re-verified recently (top cards should be re-checked more often; keep a `priority` field per card: `top` = weekly, `normal` = monthly).

All commands have `--help`, dry-run options where it makes sense, and tests (with small fixture copies of upstream data in `tools/carddata/tests/fixtures/`; fixtures must include the upstream license text).

### 9.5 Initial data scope and order
1. Catalog base files first: issuers, networks, programs (+ default cents-per-point with source and date, all `needs_review`), categories, issuer rules (starter entries from 7.5, `needs_review`).
2. Import from opencard-db → bonuses → benefits. Reconcile.
3. I verify the **top ~75–100 US personal cards** first (roughly: the major Chase, Amex, Capital One, Citi, Bank of America, Wells Fargo, Discover, U.S. Bank, and Barclays cards, plus popular co-branded airline/hotel cards). Mark these `priority: top`.
4. Merchants: start with ~200 common US merchants (big grocers, wholesale clubs, superstores, gas brands, streaming services, rideshare, major airlines/hotels, drugstores, home improvement, online retailers), each with a default category and **confidence level**. Note well-known coding quirks (e.g., warehouse clubs and superstores often don't count as "groceries"; gas sold at warehouse clubs may code differently from the store).
5. Rotating calendars for the current and next quarter, once issuers announce them.

### 9.6 Credits and notices (required; no PRs, credit only)
- **`THIRD_PARTY_NOTICES.md`** (repo root): for every upstream dataset actually used, give its name, URL, copyright holder, license name, the **full license text** (MIT/Apache texts in full; for CC BY 4.0, the license name + link + attribution statement), the commit SHA(s) used, and a "Changes made" statement (e.g., "Data was converted to our schema, filtered to US personal cards, merged with other sources, corrected, and verified against issuer websites").
- **`card-data/ATTRIBUTION.md`**: a human-readable credits list for the dataset.
- **In-app "Data sources & credits" page** (web + mobile), backed by `GET /api/v1/meta/attributions`. It shows each source, a link, the license, and "modified" status, plus the disclaimer that our data may differ from upstream and from the issuer.
- `catalog.json` and any data export include an `attributions` block.
- The CLI's `validate` step fails if a source in the manifest is used but missing from `THIRD_PARTY_NOTICES.md`.
- Each source is listed with its exact license; MIT notices are reproduced exactly.

---

## 10. Security and privacy (build carefully; document in `docs/SECURITY.md`)

### 10.1 Authentication (`apps/api/src/app/auth/`)
- An **`AuthProvider` interface** with two implementations:
  - **`dev_local`**: active when `AUTH_MODE=dev_local`. It resolves every request to the seeded dev user. It **refuses to start** if `APP_ENV` is `staging` or `production`, and the server logs a loud warning at startup.
  - **`accounts`**: real authentication.
- **Accounts mode:**
  - Email + password. Passwords hashed with **argon2id** (`argon2-cffi`, current recommended parameters), with a minimum length and a check against a common-password list.
  - Email verification required before email features work.
  - Password reset through single-use, short-lived tokens (stored hashed).
  - **Sessions use opaque random tokens** (≥ 256-bit), stored **hashed** in `sessions`, and can be revoked. Prefer these over long-lived JWTs.
  - **Web:** token in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie + CSRF protection for state-changing requests.
  - **Mobile:** bearer token stored in `expo-secure-store`.
  - Session rotation on login and on privilege change; "log out of all devices".
  - Optional TOTP MFA (P1 or P2).
  - Rate limits on login, registration, reset, and verification endpoints (Redis-based). Account enumeration resistant: identical responses and similar timing for "email exists" vs. "doesn't exist".
- Passkeys/WebAuthn: planned for later; keep the auth module open to adding it.
- **Before deploying, I may choose to replace parts with a managed auth provider.** Keep the provider boundary clean so that swap stays possible.

### 10.2 Email protection (meticulous)
- **Encrypt emails at rest** with AES-256-GCM (Python `cryptography`), using **envelope encryption**: a data key protected by a master key. In dev the master key comes from `.env`; in production it comes from a key management service (KMS), not yet chosen; build a `KeyProvider` interface for it.
- Store `key_version` for rotation, and write a `rotate-email-keys` maintenance command.
- **Blind index** for lookup and uniqueness: `HMAC-SHA256(normalized_email, separate_index_key)`. Normalize by trimming and lowercasing. Don't apply provider-specific dot or plus rules unless I decide otherwise. Never search or index the plain email.
- Decrypt only in (a) the email-sending service and (b) the user's own "account settings" view. No other code path may read the plain email (use a narrow service function; add a test or lint check that guards this).
- **Never log emails.** Add a logging filter that redacts anything shaped like an email address (and digit runs of 12–19 digits, which may be card numbers) from all logs and error reports.
- Emails are excluded from analytics, error tracking, and audit events.
- Account deletion removes the email row immediately and the user data through cascades (with an optional grace period: `deleted_pending` for up to N days, during which data is unreadable).
- Users can export their data (JSON) and delete their account.

### 10.3 General
- Strict CORS (allow-list of origins), security headers (CSP on web, HSTS in production), Pydantic validation on every input, request size limits.
- Parameterized queries only (SQLAlchemy).
- Authorization: every user-owned resource is checked by `user_id`; admin endpoints require `is_admin`. Write tests that try to access another user's data and expect `404`.
- Dependency auditing in CI (`pip-audit` / `uv` equivalent, `pnpm audit`), gitleaks for secret scanning, pre-commit hooks.
- CSV import is parsed client-side. The upload endpoint accepts only normalized rows (date, description, amount, optional category) and **rejects any field containing 12–19-digit runs** (possible card numbers) or other account-number patterns.
- Receipt scanning (later): images are kept in memory only, never written to disk or object storage, and deleted after extraction.
- Analytics (if added later) must be privacy-friendly and must never receive emails, merchant text, or amounts tied to a user.

---

## 11. API design (v1)

- Base path `/api/v1`. JSON. Errors follow RFC 9457 problem details.
- Endpoint groups (P1 marked; the rest are stubbed or planned):
  - `GET /health` [P1]
  - `GET /meta/attributions`, `GET /meta/disclaimers` [P1]
  - `POST /auth/register`, `/auth/login`, `/auth/logout`, `/auth/logout-all`, `/auth/verify-email`, `/auth/request-password-reset`, `/auth/reset-password`, `GET /auth/session` [P1, enabled only in accounts mode]
  - `GET/PATCH /me`, `GET/PUT /me/valuations`, `GET /me/export`, `DELETE /me` [P1]
  - `GET /catalog/cards` (filters: issuer, network, fee range, category strength, status, card_kind=personal by default), `GET /catalog/cards/{slug}`, `GET /catalog/programs`, `GET /catalog/categories`, `GET /catalog/merchants?query=` [P1]
  - `GET/POST/PATCH/DELETE /wallet/cards` [P1]
  - `GET/POST/PATCH/DELETE /transactions`, `POST /transactions/import` (normalized rows only) [P1 / P2]
  - `GET/POST/PATCH/DELETE /recurring` [P1]
  - `GET/POST/DELETE /quick-add` [P1]
  - `GET /rewards/summary?from&to&group_by=` (chart-ready), `GET /rewards/missed`, `GET /rewards/best-card?merchant=|category=` [P1]
  - `GET /cards/{user_card_id}/fee-check`, `/credits`, `/signup-bonus` [P2]
  - `POST /recommendations/fit` (candidate card(s)), `POST /recommendations/what-if`, `GET /recommendations/ecosystem` [P2]
  - `GET /planner`, `GET/PUT /planner/profile` (credit profile, loan pause, preferences), `GET/POST /planner/applications` [P2]
  - `GET/POST/PATCH /household/members` [P2]
  - `POST /reports/merchant`, `POST /reports/data`, `GET /changelog` [P2]
  - `/admin/...` moderation endpoints [P2]
- `scripts/export_openapi.py` writes `packages/api-client/openapi.json` **without starting the server**. `pnpm gen:client` regenerates the types. CI fails if the generated client is out of date.

---

## 12. Web app (`apps/web`)

- Next.js App Router, TypeScript strict, Tailwind, shadcn/ui; light and dark themes; responsive; accessible (WCAG AA contrast, keyboard navigation, labels).
- Data fetching: TanStack Query + the generated `api-client`.
- Auth-mode aware: in dev_local mode the app goes straight to the dashboard; in accounts mode it shows login/registration.
- Pages:
  - [P1] Dashboard (earned vs. missed, by month/category/card)
  - [P1] Wallet (cards with our generic visuals)
  - [P1] Card detail (catalog)
  - [P1] Add spending + quick-add
  - [P1] Transactions list
  - [P1] Recurring bills
  - [P1] Best-card lookup
  - [P1] Settings (point valuations, timezone, theme)
  - [P1] Data sources & credits
  - [P1] Privacy policy (DRAFT)
  - [P1] Terms (DRAFT)
  - [P1] Disclaimer
  - [P2] Card explorer, Fit analysis, What-if simulator, Ecosystem, Planner timeline, Household, Credits tracker, Sign-up bonus tracker, Fee checks, Merchant lookup + reports, Changelog, Admin queues
- **Generic card visual component:** a rounded card with a gradient from `color`, the card name, the issuer name as text, and the network as text. **No logos, no artwork.**
- **Signature visuals (custom SVG):**
  - Overlap view: the user's category coverage vs. the candidate's, showing overlap % and new categories (a matrix/bar hybrid is fine if a Venn diagram is unclear; propose options to me).
  - Planner timeline: months on the x-axis, recommended applications, blocked periods (5/24, loan pause), bonus deadlines.
- Disclaimers placed per ground rule 5.

## 13. Mobile app (`apps/mobile`)

- Expo + Expo Router, TypeScript, TanStack Query + the shared `api-client`, `design-tokens`.
- Charts with Victory Native (XL); generic card visual recreated with RN/Skia.
- Secure token storage (`expo-secure-store`).
- Phase 0: a hello screen that calls `/health` and `/meta/attributions` and shows the results.
- P3: core flows, widgets, Siri/Assistant shortcuts, push notifications.

---

## 14. Background jobs (ARQ)

- `materialize_recurring_expenses` (daily, idempotent: never double-logs a period)
- `signup_bonus_deadline_reminders`, `credit_reset_reminders`, `annual_fee_upcoming`, `rotating_activation_reminders` (P2/P3)
- `monthly_report` (P4)
- `notify_data_changes` (P2): when `data_changelog` gets an entry, notify users who hold that card
- Jobs must be idempotent, logged without personal data, and covered by tests.

---

## 15. Roadmap

| Phase | Scope | Done when |
|---|---|---|
| **0 — Foundation** | Everything in Section 16 | `pnpm dev` runs api + worker + web; mobile hello screen hits the API; migrations apply; the first cards are imported to drafts, reconciled, and a few verified and seeded; CI green |
| **1 — MVP** | 4.1 core (except CSV), 4.2 point valuations/caps/rotating/best-card, auth accounts mode (built, tested, off by default), legal draft pages, credits page | I can track a month of real spending across my cards locally and see earned vs. missed correctly |
| **2 — Planning** | Card explorer, fit, what-if, ecosystem, planner, household, credits, sign-up bonus, fee check, merchant reports, data reports, changelog, admin, CSV import | Recommendations come with clear "why" explanations; golden scenarios cover the planner |
| **3 — Mobile & QoL** | Mobile core flows, widgets, shortcuts, push notifications | |
| **4 — Engagement** | Monthly report email, achievements, shareable "Wrapped" card, receipt scanning | |
| **Pre-launch** | Switch to `AUTH_MODE=accounts`, choose hosting + KMS + email provider, legal review of privacy policy/terms, security review, load test | |

---

## 16. Phase 0 — first session (do these in order)

1. **Plan:** read this whole brief, then present a concise plan for Phase 0, plus any questions (see Section 17). Wait for my approval. **[CHECKPOINT]**
2. **Repo init:** git init, `.gitignore` (Python, Node, Expo, Next, `.env*` except `.env.example`, `card-data/upstream/*` except `manifest.json`, `card-data/dist/`), `.editorconfig`, `pnpm-workspace.yaml`, `turbo.json`, root `package.json`, uv workspace root `pyproject.toml`, pre-commit (ruff, prettier, eslint, gitleaks), `CLAUDE.md`, `docs/PROGRESS.md`, `docs/ARCHITECTURE.md` (short), `docs/adr/0001-monorepo-and-stack.md`.
3. **Infra:** `infra/docker-compose.yml` with Postgres (latest stable major), Redis, Mailpit; health checks; named volumes. Root scripts `db:up`, `db:down`, `db:reset`. `.env.example` with every variable documented (`APP_ENV`, `AUTH_MODE`, `DATABASE_URL`, `REDIS_URL`, `EMAIL_ENC_MASTER_KEY`, `EMAIL_INDEX_KEY`, `SESSION_SECRET` or similar, `CORS_ORIGINS`, `MAIL_*`, `NEXT_PUBLIC_API_URL`, `EXPO_PUBLIC_API_URL`), plus a script to generate strong dev keys. **[CHECKPOINT]**
4. **Backend skeleton (`apps/api`):** app factory, config, logging with redaction filter, error handling (problem details), CORS, `/api/v1/health`, `/api/v1/meta/attributions` (reads from the database), `/api/v1/meta/disclaimers`. AuthProvider interface + `dev_local` provider (+ startup guard) + accounts-mode skeleton with password hashing, session tables, and email encryption/blind-index utilities **implemented and unit-tested** (endpoints can follow in Phase 1). Base repository that requires `user_id`. ARQ worker skeleton with one no-op scheduled job.
5. **Database schema:** SQLAlchemy models for all of Section 7.1, 7.2, and the P1 parts of 7.3 (create P2+ tables now if it's simple, otherwise leave clear TODOs). First Alembic migration. Seed script for the dev-local user + primary household member. Tests: migration up/down, user isolation test, money/decimal type tests. **[CHECKPOINT]**
6. **Domain engine scaffold:** data classes + `valuation.py`, `earn.py` (effective dating, precedence, exclusions, caps incl. cardmember year, rotating activation), `scoring.py`, `best_card.py` with unit tests and the golden-scenario runner with the first 4–5 golden cases from Section 8. Other modules can be stubs with TODOs.
7. **API client generation:** `export_openapi.py` → `packages/api-client` (openapi-typescript + openapi-fetch wrapper), `pnpm gen:client`, drift check script.
8. **Web skeleton (`apps/web`):** Next.js + Tailwind + shadcn/ui init (add the chart component), theme + dark mode, layout with footer disclaimer, pages: Dashboard placeholder that calls `/health`, "Data sources & credits" page calling `/meta/attributions`, draft Privacy/Terms/Disclaimer pages. Generic card visual component with a story/demo page.
9. **Mobile skeleton (`apps/mobile`):** Expo + Expo Router app in the monorepo, `design-tokens` and `api-client` working, hello screen showing `/health` and attributions. Install and verify Victory Native + Skia + Reanimated compile with one sample chart. **[CHECKPOINT]**
10. **Card data tooling (`tools/carddata`):** Pydantic models for every `card-data` file type + JSON Schema export; implement `fetch`, `import` (opencard, bonuses, benefits adapters), `reconcile`, `validate`, `build`, `seed`; `review` can be a minimal first version. Create the base catalog files (issuers, networks, programs, categories, issuer-rules starters as `needs_review`). Write `THIRD_PARTY_NOTICES.md` and `card-data/ATTRIBUTION.md` from the manifest. Run fetch → import → reconcile, and show me `REVIEW.md`. **[CHECKPOINT]**
11. **First verified cards:** walk me through `carddata review` for 3–5 cards (I'll provide verification from issuer pages), then `validate`, `build`, `seed`, and show them through `/catalog/cards` in the web app with the "last verified" badge.
12. **CI:** GitHub Actions workflow on push to any branch: ruff, mypy, pytest, eslint, tsc, vitest, `carddata validate`, generated-client drift check, gitleaks, dependency audit. **No PR-triggered workflows.**
13. Update `docs/PROGRESS.md` and summarize what's next for Phase 1. **[CHECKPOINT]**

---

## 17. Open questions (ask me when relevant; don't assume)

1. **App name** and package scope (until then use the placeholder `rewards-planner` and scope `@rp/`).
2. License for our own code (`LICENSE`): proprietary/"all rights reserved" or an open-source license?
3. Final category taxonomy tweaks.
4. Default cents-per-point values per program (I'll confirm sources).
5. Whether household members can pool points (issuer-specific; default: model pooling only within one member unless the issuer allows household pooling).
6. Email provider, KMS, and hosting (pre-launch).
7. Whether to add TOTP MFA in Phase 1 or 2.
8. Overlap visual style (Venn vs. matrix/bar). Show me 2–3 quick prototypes in Phase 2.

---

## 18. Conventions

- **Python:** `src/` layout, type hints everywhere, mypy strict for `domain/` and `security/`, ruff format + lint, async SQLAlchemy sessions through dependency injection, no business logic in routers, the domain layer has zero imports from db/api.
- **TypeScript:** strict, no `any`, generated client types only (no hand-written API types), zod for forms.
- **Naming:** snake_case in Python and JSON APIs; camelCase in TS. Map at the client boundary only if needed (prefer keeping snake_case in API types for simplicity).
- **Money:** integer cents everywhere; format only in the UI. **Rates:** Decimal/strings over the API, never floats for money math.
- **Dates:** ISO 8601; user-local dates for transactions; UTC timestamps for system events.
- **Tests:** every bug fix gets a test; every engine change runs the golden scenarios.
- **Docs:** short ADRs for significant decisions; keep `PROGRESS.md` current.
- **Commits:** Conventional Commits, small and focused, no PRs.
