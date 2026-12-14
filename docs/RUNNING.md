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

| Page                | URL                                            | What you should see                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard           | `/`                                            | **Earned / Missed / Captured / Spending** totals for a period (last 6 or 12 months, this year, this month). **Earned vs. missed** stacked bars by month, a **breakdown** by card or category, and **Biggest misses** with the better card and why. A note appears when purchases have no card recorded. With no spending: links to Wallet and Spending. The **API status** card sits below.                                                                                  |
| Best card           | `/best-card`                                   | Quick picks (Dining, Groceries, Gas, Travel, Costco, Amazon), merchant search, a category override, an amount and a portal checkbox. It ranks your open cards with the value, cents per dollar and reasons, such as cap room left, "then $100 at 1x", exclusions and pooling. It also notes when a merchant's coding varies or you picked a different category.                                                                                                              |
| Settings            | `/settings`                                    | **Appearance**: light, dark or system. It's saved to your account (it follows you to other devices) and in the browser; the header's theme menu saves the same way. **Time zone**: a picker of IANA zones with "Use this device's". **Point values**: our default and its source for each points or miles program, a box for your own value (empty = default, 0–10¢), Save and "Reset all to defaults". Saving refreshes the dashboard and best-card values.                 |
| Changelog           | `/changelog`                                   | Card-data changes (e.g. a rate change), newest first. "Changes to your cards" shows notices for cards in your wallet; mark them read.                                                                                                                                                                                                                                                                                                                                        |
| Merchant            | `/merchants/{slug}`                            | How a merchant usually codes and any confirmed per-card codings. **Report how this coded** and **Report outdated or incorrect data**. Transactions link here and have a "Report coding" action.                                                                                                                                                                                                                                                                              |
| Admin               | `/admin`                                       | Admins only (404 otherwise): merchant-report queue (3+ matching reports put a group first; accept for a card or a whole network), data-report queue, read-only card-data status and staleness.                                                                                                                                                                                                                                                                               |
| Two-factor sign-in  | `/account`                                     | Accounts mode only: set up with a QR code or manual key, confirm with a code, keep the 10 recovery codes, turn off with password plus code. Sign-in then asks for a code.                                                                                                                                                                                                                                                                                                    |
| Fit                 | `/fit`                                         | How a card you're considering fits your spending: overlap, gains by category, net yearly value, first-year extras and the reasons. Uses your last 12 months or a yearly budget.                                                                                                                                                                                                                                                                                              |
| What if             | `/what-if`                                     | Add catalog cards or remove wallet cards; yearly rewards, fees, benefits and net update live.                                                                                                                                                                                                                                                                                                                                                                                |
| Ecosystem           | `/ecosystem`                                   | Your programs, the pooling in effect (including through a household member's card where the issuer allows it) and pooling opportunities.                                                                                                                                                                                                                                                                                                                                     |
| Planner             | `/planner`                                     | A 12/24-month plan per household member from the issuer-rule data: when to apply for which card, why, and why not now for the rest. Profile (loan pause, yearly limit, spacing) and your applications are on the same page.                                                                                                                                                                                                                                                  |
| Household           | `/household`                                   | Add or rename members; each has their own cards, 5/24 count and plan. Assign a card's holder in the Wallet.                                                                                                                                                                                                                                                                                                                                                                  |
| Card trackers       | `/wallet/{id}/fee-check`, `/credits`, `/bonus` | Per wallet card: whether it earns its fee (with downgrades), statement credits (record usage), sign-up bonus progress (targeted offers, mark received). `/wallet/credits` lists credits about to reset.                                                                                                                                                                                                                                                                      |
| CSV import          | `/transactions/import`                         | Parsed in your browser: map columns, preview with category auto-fill and duplicate flags, import, undo a whole import.                                                                                                                                                                                                                                                                                                                                                       |
| Overlap designs     | `/dev/overlap`                                 | Three overlap visual prototypes (A share bar, B two circles, C category bars) to choose from.                                                                                                                                                                                                                                                                                                                                                                                |
| Card visuals        | `/dev/cards`                                   | Six generic card visuals (gradient + name/issuer/network as text, no logos), each with a **Last verified** or **Not yet verified** badge. The gold and platinum cards show the readable-text logic on light colors.                                                                                                                                                                                                                                                          |
| Recurring           | `/recurring`                                   | Bills that log themselves; better-card note with one-click switch; pause/resume; monthly total. The worker logs due charges hourly.                                                                                                                                                                                                                                                                                                                                          |
| Spending            | `/spending`                                    | Add a purchase or refund (merchant autocomplete, category auto-fill, card used), quick-add buttons, recent entries.                                                                                                                                                                                                                                                                                                                                                          |
| Transactions        | `/transactions`                                | All spending with month/card/category/merchant filters, totals, edit and delete.                                                                                                                                                                                                                                                                                                                                                                                             |
| Wallet              | `/wallet`                                      | Your cards: add from the catalog (open date, nickname, notes; no numbers), edit status/dates, remove.                                                                                                                                                                                                                                                                                                                                                                        |
| Edit card terms     | `/wallet/{id}/terms`                           | **Edit card terms** (`/wallet/{id}/terms`, from each wallet card): turn a catalog rule off ("Not on my card"), add your own rule (category, merchant, portal or base rate, with an optional cap and dates), and enter or replace rotating quarters (categories, merchants, rate, cap, activation). Edits apply only to your copy of the card, persist across sign-ins, show "(your edit)" in reasons, and "Undo all my edits" resets. The card shows a **Your edits** badge. |
| Card detail         | `/cards/<slug>`                                | Full terms, rotating quarters, credits, pooling, sources and "Add to my wallet".                                                                                                                                                                                                                                                                                                                                                                                             |
| Cards               | `/cards`                                       | Verified cards (after `carddata seed`): generic visual, "Last verified" badge, fee, earning rates with caps, credits, welcome offer, issuer link and the "verify with the issuer" disclaimer.                                                                                                                                                                                                                                                                                |
| Data sources        | `/credits`                                     | The data disclaimer, plus "No third-party data sources are in use yet." This fills in after step 10/11 seeds the attributions.                                                                                                                                                                                                                                                                                                                                               |
| Disclaimer          | `/disclaimer`                                  | The **DRAFT** banner, plus the full disclaimer texts loaded from the API.                                                                                                                                                                                                                                                                                                                                                                                                    |
| Privacy / Terms     | `/privacy`, `/terms`                           | Draft legal pages with the **DRAFT — requires legal review before launch** banner.                                                                                                                                                                                                                                                                                                                                                                                           |
| Footer (every page) | —                                              | "**Not financial advice.**" plus links to Disclaimer, Privacy, Terms, Data sources.                                                                                                                                                                                                                                                                                                                                                                                          |

**Things to try:**

- **Theme:** use the sun/moon button (top right) and switch between Light, Dark, and System. Every page should stay readable in both themes.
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

## 6. Feature inventory (Phase 2, Wave B)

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
