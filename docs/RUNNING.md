# Running, testing, and viewing the app

This guide covers how to run everything locally, what you can see and try today, and how to check progress. It reflects the end of **Phase 0, step 9**. Sections are marked when later steps change something.

---

## 1. One-time setup

**Prerequisites:** Node ≥ 22.12 (22.22+ or 24 LTS recommended), pnpm 12, uv, Docker Desktop, git. On iOS: the **Expo Go** app from the App Store (it must support Expo SDK 58).

From the repo root (`Credit Wallet/`):

```powershell
pnpm install              # JS dependencies for all packages
uv sync --all-packages    # Python dependencies (installs Python 3.15 if needed)
pnpm env:init             # creates .env with strong random dev keys (safe to re-run)
pnpm db:up                # starts Postgres 19, Redis, Mailpit (Docker Desktop must be running)
pnpm db:migrate           # creates all database tables
pnpm db:seed              # creates the local dev user ("Local Dev") and their household member
pre-commit install        # optional: run checks on every commit
```

---

## 2. Run the web app

```powershell
pnpm db:up    # if the containers aren't running
pnpm dev      # starts the API (port 8000), the background worker, and the web app (port 3000)
```

Stop with `Ctrl+C`. Then open:

| URL                                 | What it is                                                      |
| ----------------------------------- | --------------------------------------------------------------- |
| http://localhost:3000               | Web app                                                         |
| http://localhost:8000/docs          | Interactive API docs (Swagger), available in development only   |
| http://localhost:8000/api/v1/health | Raw API health JSON                                             |
| http://localhost:8025               | Mailpit: every email the app sends in dev lands here (none yet) |

### What to look at on the web

Five destinations in the top bar (a bottom tab bar on phones): **Overview, My cards, Coverage, Spending, Next card**. Everything else is in the account menu.

| Page          | Where                                         | What you should see                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------- | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Overview      | `/`                                           | New user: a short welcome and a **Get started** checklist (add cards, log spending, see coverage, find your next card), each ticked from your real data. With data: earned / missed / captured / unused credits for a period, **Coming up** (quarters to activate, credits about to reset, bonus deadlines), **Use these cards** (the best card where you spend most), earned vs. missed (by month, card or category) and the biggest misses. |
| My cards      | `/wallet`                                     | Your cards as card art with program, fee and status; **Add a card** (search the catalog, open date, nickname). Credits tab for credits about to reset. Each card opens its hub.                                                                                                                                                                                                                                                               |
| Card hub      | `/wallet/{id}`                                | Tabs: Overview (earn rules in plain words, rotating activation, choice pick, details, close/remove) · Fee check · Credits · Sign-up bonus · Edit terms (your own changes, only for you).                                                                                                                                                                                                                                                      |
| Coverage      | `/coverage`                                   | **Which card for…?** (store search or category chips), then the **coverage map**: categories × your cards in ¢ per $1, the best card checked, overlaps marked, gaps flagged with a "Find a card" link, the best card's yearly edge. Then cards doubling up, gaps, cards that never win, and points pooling. On phones each category is a compact card.                                                                                        |
| Spending      | `/spending`                                   | Tabs: Add (quick-add buttons, the form, recent purchases) · History (filters, edit, delete) · Recurring (bills that log themselves) · Import (CSV, parsed in your browser).                                                                                                                                                                                                                                                                   |
| Next card     | `/next`                                       | Tabs: Recommended (the 12/24-month plan with "why" and "why not now", your planning settings and applications) · Compare a card (`?card=<slug>`; the overlap chart and what it adds) · What if · Browse (the catalog with filters).                                                                                                                                                                                                           |
| Card detail   | `/cards/{slug}`                               | Large card art, the key numbers first (fee, top rate, welcome offer), **Compare with my cards**, then terms, transfer partners, issuer rules, credits, sources and "Last verified".                                                                                                                                                                                                                                                           |
| Settings      | `/settings`                                   | Account menu → Settings. Tabs: General (theme, time zone) · Point values · Household.                                                                                                                                                                                                                                                                                                                                                         |
| Account menu  | `avatar, top right`                           | Settings, Account (name, email, export, delete, two-factor sign-in), Changelog, Data sources, Admin (admins only), theme.                                                                                                                                                                                                                                                                                                                     |
| Card visuals  | `/dev/cards`                                  | Every catalog card in the new per-issuer art at small, medium and large sizes.                                                                                                                                                                                                                                                                                                                                                                |
| Old addresses | `/fit, /planner, /transactions, /best-card …` | Redirect to the matching tab (e.g. `/transactions` → Spending → History).                                                                                                                                                                                                                                                                                                                                                                     |

**Things to try:**

- **Theme:** account menu (avatar, top right) → Light, Dark or Match device. Every page should stay readable in both themes.
- **Keyboard:** press `Tab` on a fresh page. The first stop is a "Skip to content" link, and every control has a visible focus ring.
- **API down:** stop the API (or open the web app with only `pnpm --filter @rp/web dev`). The dashboard shows "Can't reach the API…" instead of crashing.
- **Security headers:** in browser DevTools → Network → any page → Response headers, you'll see `Content-Security-Policy`, `X-Frame-Options: DENY`, etc.

---

## 2b. Try accounts mode (real sign-in, off by default)

The default is `AUTH_MODE=dev_local`: every request is the local dev user and there is nothing to sign in to. To try real accounts locally:

1. In the root `.env`, set `AUTH_MODE=accounts`. `pnpm env:init` already generated the keys it needs.
2. Restart `pnpm dev`, with `pnpm db:up` running (Postgres, Redis and Mailpit).
3. Open http://localhost:3000/register and create an account. The header now shows **Sign in** / **Create account**.
4. Open **Mailpit**, the local inbox, at http://localhost:8025. Click the **Confirm your email** link; it opens `/verify-email` on the web app.
5. Sign in at `/login`. Your name appears in the header; **Account** (`/account`) shows your profile, email, data export and delete.
6. Try **Forgot password?**: the reset email arrives in Mailpit, and changing the password signs you out everywhere.

Set `AUTH_MODE=dev_local` again to go back. Accounts you create stay in the local database (`pnpm db:reset --yes` clears everything).

## 3. Run the mobile app on iOS (Expo Go)

Your iPhone and computer must be on the **same Wi-Fi network**. Use a trusted network only: in `dev_local` mode, anyone who can reach the API is signed in as the dev user.

1. **Find your computer's LAN IP:** run `ipconfig` and use the "IPv4 Address" of your Wi-Fi adapter (e.g. `192.168.1.20`).
2. **Point the app at it:** in the root `.env`, set
   `EXPO_PUBLIC_API_URL=http://192.168.1.20:8000` (your IP).
3. **Allow it through Windows Firewall** (first time only). When Windows asks, allow **Python** and **Node.js** on **Private networks**. Or allow inbound TCP **8000** (API) and **8081** (Expo/Metro).
4. **Start the API on the LAN** (terminal 1):
   ```powershell
   pnpm db:up
   pnpm dev:api:lan
   ```
   This replaces the API part of `pnpm dev` (both use port 8000), so don't run `pnpm dev` at the same time. To use the web app alongside it, run only the web app in another terminal: `pnpm --filter @rp/web dev`.
5. **Start Expo** (terminal 2):
   ```powershell
   pnpm dev:mobile
   ```
6. **Open on iPhone:** scan the QR code in the terminal with the **Camera** app, then tap the banner to open in Expo Go. The first time, iOS asks for **Local Network** access for Expo Go. Tap **Allow**.
7. **Reload after changes:** shake the phone, then tap **Reload**. Edits to the code hot-reload automatically.

**If the phone can't connect** (corporate or guest Wi-Fi often blocks device-to-device traffic): run `pnpm --filter @rp/mobile exec expo start --tunnel`. It may ask to install `@expo/ngrok`. The API still needs to be reachable at `EXPO_PUBLIC_API_URL`.

### What to look at on mobile

One screen, titled **Rewards Planner**:

| Section                | What you should see                                                                                                                                         |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API status             | "Connected" (green), version / environment / `auth: dev_local`, then `database: ok`, `redis: ok`. If it says "Can't reach the API at …", recheck steps 1–4. |
| Data sources & credits | The data disclaimer plus "No third-party data sources are in use yet." (fills in after step 10/11).                                                         |
| Earned vs. missed      | Stacked bars with SAMPLE data, drawn with Skia (proves Victory Native + Skia + Reanimated work on device).                                                  |
| Generic card           | A "Sapphire Preferred / Chase / VISA" card visual with a navy gradient and white text.                                                                      |
| Footer text            | "Not financial advice. Card terms change. Verify with the issuer before applying."                                                                          |

**Dark mode:** switch iOS to Dark Mode (Settings → Display & Brightness). The screen and header follow the system theme.

---

## 3b. Card data (step 10)

```powershell
cd tools/carddata
uv run carddata fetch --all          # snapshot approved datasets (licenses re-checked)
uv run carddata import opencard
uv run carddata import benefits
uv run carddata reconcile            # -> card-data/review/REVIEW.md
uv run carddata validate
uv run carddata seed --include-drafts   # dev only: load the needs_review drafts into Postgres
```

- Open **card-data/review/REVIEW.md** in VS Code (Ctrl+Shift+V for the preview) to see every conflict, missing field and unmapped value, with the major issuers first.
- After a seed, the web **Data sources & credits** page (`/credits`) and the mobile app's data sources section list **opencard-db**, **open-points** and **us-credit-card-benefits**, with license, version and a `Modified` badge.
- Full workflow: [DATA_PIPELINE.md](DATA_PIPELINE.md).

## 4. Tests and checks

| Command                      | What it runs                                                                                                                     |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm test`                  | All tests: API (pytest, incl. Postgres tests), engine + golden scenarios, api-client, design-tokens, web (Vitest), mobile (Jest) |
| `pnpm lint`                  | ruff + ESLint everywhere                                                                                                         |
| `pnpm typecheck`             | mypy (strict) + TypeScript everywhere                                                                                            |
| `pnpm gen:client:check`      | Fails if the generated API client is out of date                                                                                 |
| `pnpm format`                | Prettier (JS/TS/MD/YAML); ruff formats Python via pre-commit                                                                     |
| `pre-commit run --all-files` | Every pre-commit hook, including gitleaks secret scanning                                                                        |

Useful focused runs:

```powershell
pnpm --filter @rp/api test                              # all backend tests
cd apps/api; uv run pytest tests/golden -v              # just the golden engine scenarios
cd apps/api; uv run pytest tests/domain -v              # engine unit + property tests
pnpm --filter @rp/web test                              # web component tests
pnpm --filter @rp/mobile test                           # mobile component tests
pnpm --filter @rp/web build                             # production build of the web app
pnpm --filter @rp/mobile export                         # bundle iOS + Android (no device needed)
pnpm --filter @rp/mobile doctor                         # Expo's project health check
```

Postgres tests are **skipped** if the database is down. Set `REQUIRE_DB=1` to make them fail instead (CI does this).

---

## 5. Viewing progress

- **Status:** [docs/PROGRESS.md](PROGRESS.md) has the step table, every decision made, and open questions.
- **History:** `git log --oneline` gives one Conventional Commit per step.
- **Decisions:** [docs/adr/](adr/) holds the architecture decision records (stack, data isolation, TypeScript/ESLint versions, mobile stack).
- **Security:** [docs/SECURITY.md](SECURITY.md) records what is implemented and where.
- **Engine behavior:** the golden scenarios in `apps/api/tests/golden/*.yaml` are readable examples of exactly what the engine computes.
- **Database:** `docker exec -it rewards-planner-postgres-1 psql -U rp -d rewards` opens a shell, then `\dt` lists the 51 tables.

### End-to-end month check

`pnpm replay:month` (with the API running in `dev_local`, the catalog seeded, and no cards in the dev wallet):

- It replays the November 2026 golden month (`apps/api/tests/golden/real_month_november.yaml`: 17 purchases on five verified cards) through the API.
- It checks the dashboard endpoints against the engine's expected numbers: totals, earned per card, and every miss and its better card.
- It prints `OK` or each mismatch, then removes what it created.
- Add `--keep` to leave the month for the dashboard ("Last 12 months"); `--cleanup` removes it later.

---

## 6. Feature inventory (Phase 2 complete, redesigned)

**Backend (`apps/api`)**

- Health (DB + Redis), attributions, and disclaimers endpoints. RFC 9457 errors, CORS allow-list, security headers, 1 MiB request limit.
- Auth: `dev_local` by default (refuses staging/production) and a tested accounts mode: register, email verification, login (web cookie or mobile token), logout, password reset, rate limits, CSRF.
- `/me`: profile, JSON export, account deletion, your point values (`/me/valuations`).
- Catalog (filters, card detail, programs, categories, merchant search) and your wallet (cards, rotating activations, choice picks).
- Spending (purchases, refunds, quick-add) and recurring bills that log themselves (worker, hourly).
- **Rewards:** `/rewards/summary` (by month, category or card), `/rewards/missed` and `/rewards/best-card`, scored by the engine.
- Security: argon2id passwords + common-password check, AES-256-GCM envelope-encrypted emails with blind index and key rotation, log redaction of emails and card-like numbers. Data isolation: user-scoped repositories, a runtime query guard, and same-user foreign keys.
- **Rewards engine:**
  - Earn rules with effective dating and conditions: minimum purchase, intro months, spend-ratio tiers.
  - Caps by month, quarter, calendar year, cardmember year or lifetime, including per-choice caps.
  - Rotating categories with activation; choice categories, both picked and automatic.
  - Exclusions, portal rates, pooling and refunds.
  - Earned/optimal/missed scoring and best-card ranking with reasons.

**Card data:** 35 verified cards, 38 issuer rules, transfer partners, product-change paths, household points sharing, point awards, rotating calendars, 231 merchants and researched point values, with the `carddata` pipeline (see section 4).

**Web:** dashboard (earned vs. missed), Best card, Wallet, Spending, Transactions, Recurring, Cards and card detail, Settings, Account, auth pages, Data sources, and the draft legal pages.

**Mobile:** the hello screen described in section 3, plus secure token storage.

**Not built yet:** everything from Phase 2 on (see the brief).
