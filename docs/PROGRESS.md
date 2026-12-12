# Progress

## Phase 0: Foundation (in progress)

| Step                      | Status                         |
| ------------------------- | ------------------------------ |
| 1. Plan                   | ✅ Approved                    |
| 2. Repo init              | ✅ Done                        |
| 3. Infra                  | ✅ Done                        |
| 4. Backend skeleton       | ✅ Done                        |
| 5. Database schema        | ✅ Done                        |
| 6. Domain engine scaffold | ✅ Done                        |
| 7. API client generation  | ✅ Done                        |
| 8. Web skeleton           | ✅ Done                        |
| 9. Mobile skeleton        | ✅ Done (device check pending) |
| 10. Card data tooling     | ✅ Done (checkpoint)           |
| 11. First verified cards  | ✅ Done                        |
| 12. CI                    | ✅ Done                        |
| 13. Wrap-up               | ⏳ Next                        |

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

### Steps 7–9 decisions

- **JS toolchain (ADRs 0003, 0004):** TypeScript 6.0.3 and ESLint 10, with `@eslint/compat` shims for legacy Next.js/Expo plugins. pnpm 12's supply-chain policy (minimum release age and build-script allow-list) is kept on.
- **API client:** `pnpm gen:client` regenerates it and `pnpm gen:client:check` checks for drift. Every endpoint documents RFC 9457 problem responses, so error types are generated too.
- **Web:**
  - Next.js 16.5 with Cache Components and partial prefetching, Tailwind 4, shadcn/ui (Radix, `cn`), Recharts 3.8 (pinned by shadcn's chart component).
  - Vitest runs on happy-dom, since jsdom 31 needs Node >= 22.22.2.
  - Security headers and CSP are set. A nonce-based CSP is a pre-launch item.
- **Design tokens:** one source for web (generated `tokens.css`) and mobile. Tests enforce WCAG AA and readable card text for any card color.
- **Mobile:**
  - Expo SDK 58 (RN 0.88.2) with pnpm isolated installs; no hoisting needed.
  - Victory Native 42.0.1 with `@shopify/react-native-skia` 2.14.0 (the Expo-supported pair; see ADR 0004).
  - Jest via jest-expo, plus React Native Testing Library.
  - Verified: iOS and Android bundles build, `expo-doctor` passes 20/20, and the API URL is inlined. **Not yet run on a device** (no emulator on this machine).
- `pnpm dev` runs api, worker and web. `pnpm dev:mobile` runs Expo. `pnpm dev:api:lan` exposes the API on the LAN for phone testing (trusted networks only).
- **Suggested:** update Node to >= 22.22 (or 24 LTS) when convenient.

### Step 10 decisions (card data tooling)

- `tools/carddata` (Typer) implements fetch, import, reconcile, review (minimal), validate, build, seed, notices, schema, report-stale and sync. See [DATA_PIPELINE.md](DATA_PIPELINE.md).
- **License re-check at fetch time:** `andenacitelli/credit-card-bonuses-api` is **MIT + Commons Clause** (no selling), not plain MIT as the brief lists. It is **excluded** like a non-commercial license (decision pending; see open questions).
- **opencard-db:** data is CC BY 4.0 and code is MIT. Card images are explicitly not covered, and they are never fetched (sparse checkout) or read.
- **Import results (2026-12-12):**
  - opencard-db: 359 US personal cards.
  - us-credit-card-benefits: 194 personal cards, of which 158 matched opencard-db records (slug, name or alias).
  - 393 drafts total: 176 complete enough to verify (`needs_review`), 217 `draft`.
  - 123 drafts have source conflicts (e.g. Chase Aeroplan annual fee: $195 vs $95).
- **Unmapped labels are reported, never guessed.** Brand-specific earn rates (United, Marriott, Costco...) wait for the merchant catalog (Phase 1).
- **Valuations:** replaced in step 11 by researched values (see below).
- **Starter catalog files** (issuers, networks, programs, categories, issuer-rules) are `needs_review`. The categories follow the brief's starter taxonomy, with `travel_general` as the parent of airfare/hotels/car rental and `transit` as the parent of rideshare.
- `pnpm data:seed` seeds verified cards. `uv run carddata seed --include-drafts` (dev only) seeds the 176 `needs_review` drafts for UI testing.

### Step 11 decisions (first verified cards)

Every discrepancy and choice is logged in [DATA_DECISIONS.md](DATA_DECISIONS.md).

- **Verified against issuer pages (2026-12-12):** Chase Sapphire Preferred, American Express Gold, Capital One Venture X (`priority: top`, re-verified every 30 days).
- **Discrepancies fixed from the issuer pages:**
  - Amex Gold foreign transaction fee: opencard-db said 2.7%; the issuer says none.
  - Amex Gold bonus: opencard-db had an outdated 60k.
  - Amex Gold dining cap was missing.
  - Sapphire Preferred was missing gas, EV charging and vacation homes, and listed all groceries instead of online groceries only.
  - Venture X was missing vacation rentals and Capital One Entertainment.
- **Bilt cards:** the issuer is **Column N.A.** (Bilt is the rewards program).
- **Point values:** median of The Points Guy, Upgraded Points and Frequent Miler (December 2026 / Q4 2026) for all 20 points and miles programs.
- **Sign-up bonus data:** us-credit-card-benefits (MIT, updated weekly) replaces credit-card-bonuses-api (Commons Clause, still excluded). The bonuses matched the issuer pages exactly.
- **Catalog additions:**
  - Categories: `online_groceries` (child of groceries) and `vacation_rentals` (child of travel).
  - First merchants (`catalog/merchants/core.yaml`): Lyft, Peloton, Airbnb, Vrbo, Vacasa, Plum Guide, Homestay.com, Capital One Entertainment.
- **API:** `GET /api/v1/catalog/cards` returns verified cards only, with the terms in force today: fee, earn rules with caps, credits, sign-up bonus, `last_verified_on`, and the "verify with issuer" disclaimer.
- **Web:** new **Cards** page (`/cards`) with generic visuals, a "Last verified" badge on every card, the disclaimer, and a plain link to the issuer page (no tracking).
- **open-points** (ODbL) added as a third source and credited ("Data: open-points (ODbL)") in the app, README and notices. It cross-checked the three verified cards; the one disagreement (Amex Gold minimum spend) is logged.
- carddata tests now copy only the reference catalog (not the real verified cards). The real cards are checked by `carddata validate`.

### Step 12 decisions (CI)

- **Remote:** https://github.com/StevenRud7/Credit-Card-Wallet (branch `main`). Pushes go straight to `main`; no pull requests.
- **Workflow:** `.github/workflows/ci.yml` runs on **push only** (every branch) plus manual dispatch. There is no `pull_request` trigger. Permissions are read-only, and a newer push cancels the older run.
- **Jobs:**
  - **Lint, format & types:** Prettier, ruff, ESLint, mypy (strict), tsc.
  - **Tests:** pytest for the API (incl. golden engine scenarios) and carddata, Vitest and Jest, against a Postgres 19 service container with `REQUIRE_DB=1`, so database tests fail instead of skipping.
  - **Contracts:** API client drift check, `carddata validate`, web production build.
  - **Security:**
    - gitleaks over the full git history (binary pinned by SHA-256).
    - `pnpm audit --audit-level high` (5 moderate advisories are below this threshold).
    - `pip-audit` on the locked Python dependencies.
- **Supply chain:** third-party actions are pinned to full commit SHAs: checkout v7.0.1, setup-node v7.2.0, pnpm/action-setup v6.1.1, setup-uv v10.4.2. Node 22 and Python 3.15 (from `.python-version`) match local development.
- Checked locally with actionlint 1.7.12.
- `.gitleaks.toml` adds one narrow allowlist: open-points change-event ids (`"key": "2021-08-earn-dining"`) tripped the generic API-key rule.
- Redis isn't a CI service: the tests stub the Redis health check, and nothing else needs it yet.

### Rewards engine semantics (step 6), confirmed

1. **Precedence is strict:** merchant > portal > rotating/choice > category > base. A matching merchant rule wins even when a category rule has a higher multiplier. Ties at the same level go to the higher multiplier.
2. **Cap overflow continues down the rule list.** Spend beyond a cap earns the next applicable rule, but never less than the cap's `rate_after_cap`.
   - Example: rotating 5x dining is capped, but dining 3x still applies after the cap.
3. **Cap usage counts all spend routed to the group**, both bonus and overflow. Refunds unspend last-in-first-out: overflow is reversed first, then bonus room is given back. A purchase plus its full refund in the same period nets exactly zero.
   - A refund in a later period, when that period's cap is empty, reverses at the after-cap rate.
4. **"Optimal" is per-transaction and counterfactual.** It is the best card that was open that day, against caps as the user _actually_ used them. So `optimal >= earned` and `missed >= 0` always hold.
   - Summed "missed" can overstate when several transactions compete for the same cap room.
   - Refunds have `missed = 0`.
5. **Category hierarchy:** a rule on a parent category (e.g. `travel`) matches its children (`airfare`, `hotels`).
6. **Exclusions** match the transaction's category, the merchant's default category, or the merchant itself. They block category, rotating and choice rules, but not merchant-specific rules.
7. **Pooling:** points are valued in the pooled program on any date when a qualifying card is open in the same wallet. Household pooling is not modeled (default from 17.5).
8. **Values stay unrounded Decimal cents internally.** Rounding happens only in the UI.

### Open questions

- **Pre-launch legal:** ODbL share-alike for databases derived from open-points (see DATA_DECISIONS.md).

- Category taxonomy tweaks; default cents-per-point sources (step 10).
- TOTP MFA in Phase 1 or Phase 2.
