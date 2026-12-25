# Progress

## Phase 0: Foundation (✅ complete, 2026-12-12)

| Step                      | Status               |
| ------------------------- | -------------------- |
| 1. Plan                   | ✅ Approved          |
| 2. Repo init              | ✅ Done              |
| 3. Infra                  | ✅ Done              |
| 4. Backend skeleton       | ✅ Done              |
| 5. Database schema        | ✅ Done              |
| 6. Domain engine scaffold | ✅ Done              |
| 7. API client generation  | ✅ Done              |
| 8. Web skeleton           | ✅ Done              |
| 9. Mobile skeleton        | ✅ Done              |
| 10. Card data tooling     | ✅ Done (checkpoint) |
| 11. First verified cards  | ✅ Done              |
| 12. CI                    | ✅ Done              |
| 13. Wrap-up               | ✅ Done              |

### Done criteria (brief Section 15)

| Criterion                                                             | Evidence                                                                                             |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `pnpm dev` runs api + worker + web                                    | Web dashboard shows `ok`, `database: ok`, `redis: ok`; worker heartbeat runs every 5 minutes         |
| Mobile hello screen reaches the API                                   | Expo Go on iPhone over the LAN (`pnpm dev:api:lan` + `pnpm dev:mobile`); reported OK                 |
| Migrations apply                                                      | Migration `0001` (51 tables) applies locally and in CI; tests run up/down/up                         |
| First cards imported to drafts, reconciled, a few verified and seeded | 402 drafts from 3 datasets; `REVIEW.md`; 3 cards verified against issuer pages and shown at `/cards` |
| CI green                                                              | First run on `main` passed all 4 jobs (run 48998954760)                                              |

### Decisions made during Phase 0

- LICENSE: All rights reserved (proprietary).
- Git: commit directly on `main`; no PRs. Remote: https://github.com/StevenRud7/Credit-Card-Wallet (public).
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
  - Verified: iOS and Android bundles build, `expo-doctor` passes 20/20, and the API URL is inlined. Checked on your iPhone with Expo Go after step 11.
- `pnpm dev` runs api, worker and web. `pnpm dev:mobile` runs Expo. `pnpm dev:api:lan` exposes the API on the LAN for phone testing (trusted networks only).
- **Suggested:** update Node to >= 22.22 (or 24 LTS) when convenient.

### Step 10 decisions (card data tooling)

- `tools/carddata` (Typer) implements fetch, import, reconcile, review (minimal), validate, build, seed, notices, schema, report-stale and sync. See [DATA_PIPELINE.md](DATA_PIPELINE.md).
- **License re-check at fetch time:** `andenacitelli/credit-card-bonuses-api` is **MIT + Commons Clause** (no selling), not plain MIT as the brief lists. It is **excluded** like a non-commercial license (confirmed in step 11; us-credit-card-benefits replaces it).
- **opencard-db:** data is CC BY 4.0 and code is MIT. Card images are explicitly not covered, and they are never fetched (sparse checkout) or read.
- **Import results (2026-12-12):**
  - opencard-db: 359 US personal cards.
  - us-credit-card-benefits: 194 personal cards, of which 158 matched opencard-db records (slug, name or alias).
  - 393 drafts total: 176 complete enough to verify (`needs_review`), 217 `draft`. (After open-points was added in step 12: 402 drafts.)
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
- Redis became a CI service in Phase 1 step 3 (rate-limit tests).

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

### Carried over from Phase 0

- **Card data model gaps** (found while verifying; see DATA_DECISIONS.md):
  - Streaming 3x is applied to the whole category instead of Chase's merchant list.
  - No rule fields for minimum purchase or lifetime limits (e.g. Peloton's $150 minimum and $5,000 limit).
  - Exclusions are card-wide.
  - No cruise category.
- `carddata seed` adds and updates but never prunes, so the unused local `bilt` issuer row stays (harmless).
- New issuer to add when those drafts are verified: First Electronic Bank (Cardless co-brands).
- open-points also has transfer partners and award charts. These are useful for Phase 2 (`transfer-partners.yaml`, ecosystem view).
- Node: update to >= 22.22 (or 24 LTS) locally and in CI when convenient.

### Open questions

- **Pre-launch legal:** ODbL share-alike for databases derived from open-points (see DATA_DECISIONS.md). Nonce-based CSP. Hosting, KMS, email provider.
- ~~Category taxonomy (17.3)~~ **Decided:** no changes. The starter taxonomy plus `online_groceries` and `vacation_rentals` is final. Worthwhile additions may be made during development and are always reported and logged in DATA_DECISIONS.md.
- ~~TOTP MFA (17.7)~~ **Decided:** Phase 2.

---

## Frontend redesign (✅ 2026-12-22)

The site was cluttered (16 nav links scrolling sideways) and drifted from the core purpose: add your cards, see how they overlap and where they don't, know which card to use, and which to get next. Two waves of two agents (ADR 0006), plus the lead:

- **Wave 1:**
  - **U1:** new design tokens (an indigo accent, soft tones, elevation, and chart colors checked for colorblind readability). A shell with five destinations (Overview, My cards, Coverage, Spending, Next card), an account menu, a mobile bottom tab bar and a slim footer. Shared page building blocks (`components/ui/README.md`).
  - **U2:**
    - **Per-issuer card art:** generic patterns and layouts, matte/satin/metal finishes by annual fee, three sizes, and contrast tested on every theme. No logos, art or digits.
    - **A coverage engine** and `GET /rewards/coverage`: ¢ per $1 per category per card, best and runner-up, overlaps within 0.05¢, gaps under 1.5¢ (a catch-all card isn't a gap), cards that never win.
- **Wave 2:**
  - **U3:** Overview (a **Get started** checklist ticked from real data, _Coming up_ alerts, _Use these cards_), My cards with an add dialog and a per-card hub (tabs), Spending tabs, Settings tabs (Household folded in). It also fixed a hydration mismatch, a chart that could draw empty bars, and a stale refresh.
  - **U4:** Coverage (a quick lookup, the coverage map with a phone layout, summary panels, points pooling) and Next card tabs (Recommended, Compare, What if, Browse), plus card detail led by large card art and **Compare with my cards**.
- **Lead:**
  - **Tooling:** the `pnpm --filter @rp/web shot` Playwright smoke and screenshot tool (fails on console errors, failed API calls or sideways scrolling), and a separate database and ports per agent.
  - **Integration:** redirects from every old route to its tab, the nav without old prefixes, and the Next.js dev badge turned off.
  - **Card colors** that suggest each card's name.
  - **Fixed at the root:** `unwrap` treats 204 No Content as success (deletes no longer show a false error anywhere).
  - **Final sweep:** 29 routes and redirects at desktop and phone, light and dark, with real data. No problems.
- **Docker Desktop's Resource Saver** froze the database container three times. Turn it off (Settings → Resources).

## Card batch 4 and fixes (✅ 2026-12-22, before Phase 3)

- **Add a card fix:** picking a card no longer jumps to a blank area. The hidden radios were positioned against the scrolling dialog; each row is now positioned, and a click brings the open date and nickname into view (regression test).
- **12 cards verified** by four data agents (D1–D4, no shared files), each logged in DATA_DECISIONS.md. The catalog now has **47 verified cards**.
  - **Capital One / Discover (D1):** QuicksilverOne, Quicksilver Student, Quicksilver Secured, Discover it Chrome (issuer Capital One, like Discover it Cash Back). Chrome's Cashback Match is now a rewards-match bonus (see below).
  - **Citi (D2):** Strata, Strata Elite, and **Custom Cash** (finally verified from Citi's CFPB filings and page data; closed to new applicants). Strata's Self-Select category is a quarterly choice; Strata Elite's weekend-evening 6x dining is modelled at 3x with the condition in its note. Full-rate ThankYou transfers now require a Strata Premier or Elite; the no-fee Strata gets its own 70% rows. Double Cash and Custom Cash pool into a Strata Premier or Elite (widely reported). New categories: `personal_care`, `pet_supplies`.
  - **Bank of America / Wells Fargo (D3):** Unlimited Cash Rewards, Premium Rewards Elite, One Key, One Key+ (closed to new applicants). New **OneKeyCash** program at 0.9¢ (`needs_review`, one published value). Two official One Key application rules.
  - **Apple Card (D4):** a new **Goldman Sachs Bank USA** issuer (Chase's announced takeover logged, not modelled). The 2% Apple Pay rate is the base rule with the note "With Apple Pay. 1% with the titanium card or the card number", and 3% merchant rules for Apple and 10 select merchants.
- **Housekeeping:** finished agent worktrees removed; `.claude/` added to `.prettierignore` (a root `pnpm format` was reformatting files inside agent worktrees).
- **Open for you:** the ThankYou valuation (1.6¢) assumes full-rate transfers, which overstates the no-fee Strata.

## Apple Pay, rewards match, titanium look (✅ 2026-12-22, before Phase 3)

- **Apple Pay switch:** earn rules can be Apple Pay only. Each wallet card has an "I pay with Apple Pay on this card" switch, shown only on cards with such rates (on by default). Turned off, Apple Card earns 1% everywhere and 3% at Apple. The switch drives the engine, the earn list and the badges. Golden scenario `apple_pay.yaml`.
- **Rewards match bonus type:** a first-year match of everything a card earns (Discover's Cashback Match), alone or on top of a fixed bonus. The tracker shows the match so far and when the period ends; fit and the welcome-offer tile value it. Golden scenario `rewards_match.yaml`. Discover it Cash Back was re-verified ($200 + match); Discover it Chrome got a match-only bonus.
- **Titanium look:** very light, near-neutral card colors (Apple Card) render as brushed silver whatever the fee. Light but tinted silvers (Discover it Chrome) and mid grays (Quicksilver) stay plastic.
- **Top earn rate:** names the merchant a card is named after first ("Apple and 10 more merchants"). A category beats a single merchant at the same rate, and portal rates come last. Earn lists use the same order.
- **Fix:** `carddata review` changelog summaries are short (they overflowed on seed).
- Schema additions (flagged): `apple_pay_only`, `pays_with_apple_pay`, `rewards_match`; migration `0011`. Details in DATA_DECISIONS.md.

## Phase 3: Mobile and quality of life (✅ in Expo Go, 2026-12-23)

Scope and choices (approved 2026-12-22): everything that runs in **Expo Go**, with no dev build. Reminders are **local notifications** scheduled by the phone from server-computed reminders, with no push service. The planner and what-if are included. Work ran as a lead plus 4 parallel agents (Cards, Spending + Best card, Plan, Reminders + Settings), each in its own worktree, merged to `main`.

| Brief item (4.4, 13)                           | Status                                                                                                                                                                                               |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Expo app with the core features                | ✅ Home, Cards (hub, catalog detail, Explore, add card), Spending (add/edit sheet, recurring, quick-add), Plan (plan, settings, applications, compare, what-if), Best card + coverage, Settings      |
| Push notifications for the four reminder kinds | ✅ as local notifications: `GET /api/v1/reminders`, per-kind switches (`/me/notification-preferences`, also on web Settings), daily worker jobs create in-app notices. Remote push needs a dev build |
| Siri shortcut "Which card for Costco?"         | ✅ via an Apple Shortcuts **Open URL** deep link (`/search?q=`). A native App Intent needs a dev build                                                                                               |
| Home-screen widget                             | ⏳ needs a dev build (native WidgetKit code isn't available in Expo Go)                                                                                                                              |

**Design:** iOS 26 Liquid Glass, following Apple's HIG. Glass is used only on the navigation and control layer (native tabs that minimize on scroll, toolbars, sheet buttons), never on content. Inset grouped lists, system colors, the iOS type ramp, SF Symbols, form sheets with detents and discard confirmation, haptics, and Reduce Transparency / Reduce Motion fallbacks. Conventions are in `docs/MOBILE.md`. Display logic is shared with the web through `packages/shared`.

**Schema and API additions (additive; flagged per the brief):**

- New endpoints `GET /api/v1/reminders?days=` and `GET/PUT /api/v1/me/notification-preferences`.
- No new migration: preferences live in the existing `user_settings.notification_prefs` JSON.
- The notice `kind` now also takes the four reminder kinds. `NoticeOut` gained optional `title`, `href` and `due_on`.
- Pure reminder rules in `domain/reminders.py`; `earn.activation_needed()` is now public.

**Release-age policy:** Expo's newest patch releases (published 2026-12-22) are younger than pnpm's 24-hour minimum release age. The app pins the previous, aged Expo 58 releases (`@expo/ui` ~58.2.0) with no `minimumReleaseAgeExclude` entries. Upgrade after 2026-12-23 ~20:10 UTC.

**Gaps to follow up:**

- API: `GET /transactions/{id}` (spending edit links now rely on the list cache), a `member_id` filter on `/transactions`, per-transaction earned/missed in `TransactionOut`, and a rewards-kind filter on the catalog list (Explore filters on the phone).
- Mobile: promote the shared form primitives (`features/plan/controls.tsx`, `features/cards/form.tsx`, `CardChooser`, `ActionChip`) and the toolbar test helpers into `src/ui` and `src/test`. The hub's edit, close and report forms are full-height sheets with no half-height detent.
- Dev build (later): home-screen widget, Siri App Intent, remote push, `rewardsplanner://` links.

## Compare rebuild and fixes (✅ 2026-12-24, after Phase 3)

- **Engine:** new pure modules `domain/compare.py` (per-category rates for a candidate against your best open card, named; choice categories valued as picked; better/same/worse within 0.05¢), `domain/spending_basis.py` (under 90 logged days, logged spending is blended with typical spending at weight days/90) and `domain/typical_spending.py` (BLS Consumer Expenditure 2025, Table 2500; see DATA_DECISIONS.md). Fit reasons and planner "why" lines now name your card ("6¢ per $1 vs 2¢ on your Apple Card").
- **Engine fix:** What-if and fit now value your current cards for the whole year (`held_all_period`). Before, a card opened mid-year was missing for the months before it opened, so a candidate could look like it beat it.
- **API (additive, no migration):** `FitResult.rates`, `rate_overlap`, `highlights`; `spending_basis` on fit, what-if and planner responses; request field `SpendingInput.basis` (`auto` | `logged`); `spending_source` gained `blended` and `typical`. Rate reasons use category names. **Flagged schema deviation:** these keep the brief's vision (better explanations), they don't change it.
- **Shared:** `compare.ts` and `compare-view.ts` (rates, overlap, gains, head to head; ties with your card go to your card).
- **Web:** Compare a card rebuilt (verdict, overlap by rate and by spending, rates by category with your named card, gains by spending or rate); two cards head to head (`/next?tab=compare&card=a&vs=b`); a compare summary on card pages; spending-basis notes on What if and Recommended with "Use only my spending" in Compare and What if.
- **Mobile:** the same compare, two-card screen (`/compare?card=a&vs=b`) and "Compared with your cards" on card detail.
- **Fixes:** card tab bars no longer show a pointless vertical scrollbar (also Settings and Spending); Expo Go blank screen (an unreachable API address now resolves to the Expo host automatically, with a Connecting screen and an 8 s health timeout); `unstable_settings.anchor` replaces the deprecated `initialRouteName`.
- **Apple Pay on bills:** categories gain `apple_pay_accepted` (migration 0012). Apple Card's Apple Pay rates skip Utilities, Phone/internet, Insurance, Rent and mortgage and Education, so 1% applies there (DATA_DECISIONS.md).
- **Apple Pay per purchase:** `transactions.paid_with_apple_pay` (migration 0013; true/false, null = the card's setting) and `CategoryInfo.apple_pay_accepted`. Web and mobile forms ask on cards with Apple Pay rates and explain bills. **Flagged schema addition**, vision-preserving.
- **Mobile fixes and polish (2026-12-25):** API middleware no longer breaks every request in Expo Go; the launch check shows why it failed; Discard closes form sheets (it looped); card art draws its gradient natively with a solid fallback (thumbnails use no Skia), so cards always show; Settings > Appearance (System/Light/Dark); Plan shows Compare, Two cards, What if and Browse as tiles up top; unused code removed.
- **Not done (optional):** a `basis` query on GET /planner, so Recommended could offer "Use only my spending" too.

## Phase 1: MVP (✅ complete, 2026-12-13)

| Step                                                       | Status      |
| ---------------------------------------------------------- | ----------- |
| 1. Plan                                                    | ✅ Approved |
| 2. Five more verified cards, rotating calendars, merchants | ✅ Done     |
| 3. Accounts-mode auth endpoints                            | ✅ Done     |
| 4. Catalog and wallet                                      | ✅ Done     |
| 5. Spending                                                | ✅ Done     |
| 6. Recurring bills                                         | ✅ Done     |
| 7. Engine on real data                                     | ✅ Done     |
| 8. Rewards dashboard                                       | ✅ Done     |
| 9. Best-card lookup                                        | ✅ Done     |
| 10. Settings                                               | ✅ Done     |
| 11. Wrap-up                                                | ✅ Done     |

### Done criteria (brief Section 15)

**"You can track a month of real spending across your cards locally and see earned vs. missed correctly."**

| Check                                                                  | Evidence                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A month tracked end to end                                             | Golden scenario `real_month_november`: 17 purchases on five verified cards (Sapphire Preferred, Freedom Flex, Amex Gold, Discover it, Double Cash), checked against the catalog by `carddata validate`. `pnpm replay:month` sent the same month through the live API (wallet, activations, transactions, dashboard endpoints), and every number matched: earned $125.89, optimal $162.35, missed $36.46. |
| Earned vs. missed correct                                              | The month exercises activated vs. not-activated rotating categories, online groceries as groceries, a superstore exclusion, merchant rates, a portal booking, a refund and pooling. The totals were worked out by hand first, and the engine matched them to the cent.                                                                                                                                   |
| Scope (4.1 except CSV, 4.2, accounts mode, legal drafts, credits page) | Steps 2–10 above. Accounts mode is built, tested and off by default.                                                                                                                                                                                                                                                                                                                                     |
| CI green                                                               | Every Phase 1 push passed.                                                                                                                                                                                                                                                                                                                                                                               |
| Your own month                                                         | **Pending your testing.** You'll log your real spending locally; the replay is the reproducible stand-in.                                                                                                                                                                                                                                                                                                |

### After the Phase 1 checkpoint (2026-12-13)

- **No verifier name.** The card data, the `carddata review` command, the API and the card page no longer record or show who verified a card. The source links are the verification. `verified_by` was removed from the card files and schema; the `field_provenance.verified_by` column stays, unused. **Brief deviation (flagged):** section 9 asked `review` to record `verified_by = <my name>`. Earlier commits in git history still contain the name; removing it would mean rewriting history, which I won't do without your go-ahead.
- **Personal card edits** (migration `0006`; **schema addition, flagged:** three user-owned tables the brief doesn't list):
  - Users can adjust their **own** wallet card:
    - turn a catalog earn rule off
    - add their own rules (category, merchant, portal or base rate; optional cap, dates and note)
    - enter rotating quarters, or replace the catalog's quarter for their card (categories, merchants, rate, cap, activation)
  - The edits live in `user_earn_rules`, `user_hidden_earn_rules` and `user_rotating_quarters`. They are applied by `engine_loader.personalize` for that wallet card only.
  - The shared catalog is never written. Edits persist across sign-ins, are included in the data export, and are deleted with the account.
  - Reasons show "(your edit)". A user quarter's cap left empty uses the card's usual rotating cap.
  - API: `GET /wallet/cards/{id}/terms`, plus `POST`/`DELETE .../terms/rules`, `PUT`/`DELETE .../terms/hidden/{earn_rule_id}`, `PUT`/`DELETE .../terms/rotating/{year}/{quarter}` and `DELETE .../terms` (reset). Wallet cards gain `customized`; quarters gain `yours`.
  - Web: **Edit card terms** on each wallet card.

### Step 11 decisions (wrap-up)

- **Found and fixed: spending from before a card was verified earned $0.** Catalog rows start on the verification date (2026-12-12). The engine loader now treats a card's first verified terms as also in effect before then (`backfill_first_terms`; DATA_DECISIONS.md). The dashboard footnote says so.
- **`pnpm replay:month`** (`app.scripts.replay_golden_month`) replays a real-card golden month through the running API and compares every number. It only touches what it creates ("Replay ..." cards, transactions noted "golden replay") and refuses to mix with existing wallet data.
- **Resolved from the Phase 0 carry-overs:**
  - Chase's streaming merchant list (step 2).
  - Minimum purchase and lifetime limits (steps 7 and the follow-up).
- **Carried into Phase 2:**
  - Free-night awards in the fee check.
  - Bilt's 250-point floor and the Bilt Cash option.
  - Amex Platinum 2x car rentals and cruises (re-verify).
  - Citi Custom Cash verification (needs terms).
  - Statement dates for exact billing cycles and Marriott's cap year.
  - Node >= 22.22 or 24 LTS.
  - open-points transfer partners for the ecosystem view.
  - TOTP.
- **Next: Phase 2 (planning)** per the brief: card explorer, fit, what-if, ecosystem, planner, household, credits tracker, sign-up bonus tracker, fee check, merchant reports, data reports, changelog, admin, CSV import. I'll write the Phase 2 plan when you're ready.

### Step 2 decisions

Every discrepancy and choice is in [DATA_DECISIONS.md](DATA_DECISIONS.md).

- **8 verified cards**, from entry level to highest level:

  | Card                  | Fee  |
  | --------------------- | ---- |
  | Discover it Cash Back | $0   |
  | Capital One Savor     | $0   |
  | Chase Freedom Flex    | $0   |
  | Sapphire Preferred    | $95  |
  | Citi Strata Premier   | $95  |
  | Amex Gold             | $325 |
  | Venture X             | $395 |
  | Amex Platinum         | $895 |

- **Discover cards are issued by Capital One** (Discover is a division of Capital One, N.A.), so their issuer is `capital-one` with the Discover network.
- **Rotating calendars:** `catalog/rotating/2026-Q4.yaml` and `2027-Q1.yaml` (Freedom Flex, Discover it).
- **Merchant catalog:** 231 merchants, each with a default category, confidence and coding-quirk notes.
- **Sapphire Preferred streaming** is now 17 merchant rules for Chase's named services.
- **New category `department_stores`**, for Discover Q1 2027.
- **`GET /catalog/cards`** now includes the current quarter's rotating categories and activation dates.
- **The web Cards page** groups same-rate merchant rules into one line and shows the quarter's categories.
- Earn-rule minimum purchase amounts are deferred to step 7 (needs a column and engine support).

### Step 3 decisions (accounts-mode auth)

Full details are in [SECURITY.md](SECURITY.md) ("Accounts-mode behavior").

- **Endpoints**, all 404 in `dev_local`:
  - `register`, `verify-email`, `resend-verification`, `login` (web cookie or mobile bearer token), `logout`, `logout-all`, `request-password-reset`, `reset-password`, `GET /auth/session`.
  - `resend-verification` is an addition to the brief's list, so unverified users can get a new link.
- **`/me`** works in both modes: `GET`/`PATCH /me`, `GET /me/export` (JSON download), `DELETE /me` (password required; the dev user can't be deleted). `/me/valuations` comes in step 7 with the engine work.
- **Security behavior:**
  - CSRF uses a double-submit cookie.
  - Rate limits are Redis-backed. Redis is now a CI service.
  - Register, reset and login are enumeration-resistant.
  - Sessions rotate on login; a reset revokes every session.
  - Emails are decrypted only to send mail or show your own settings.
  - `rotate-email-keys` re-wraps data keys under a new master key.
- **Email** goes over SMTP (Mailpit locally); the provider is a pre-launch decision. A real register → verify → login → delete flow was checked against Mailpit and the dev database.
- **New settings:** `WEB_BASE_URL` (links in emails), `VERIFY_EMAIL_TTL_HOURS`, `RESET_PASSWORD_TTL_MINUTES`, `EMAIL_ENC_PREVIOUS_KEYS` (rotation only).
- **New dependencies:**
  - `tzdata` (API): Windows has no system time-zone database, so `zoneinfo` couldn't validate time zones.
  - `zod` 4 (web): form validation, as the brief specifies.
- **Web pages:** `/login`, `/register`, `/verify-email`, `/forgot-password`, `/reset-password`, `/account`. The header shows sign-in state in accounts mode and the dev user's name in `dev_local`. Forms validate with zod, and the API stays the source of truth.
- The OpenAPI export uses fixed all-zero placeholder keys, so the accounts-mode schema can be generated without secrets.

### Step 4 decisions (catalog and wallet)

- **Catalog API:**
  - `GET /catalog/cards` gains filters as a validated query model: `issuer`, `network`, `status`, `card_kind` (personal by default), `min_fee_cents`/`max_fee_cents` (checked on today's fee row), and `q` (card or issuer name). Unknown parameters return 422.
  - New: `GET /catalog/cards/{slug}`, `/catalog/programs` (default value and source), `/catalog/categories` (with parent) and `/catalog/merchants?query=` (name prefix first, then alias matches, so "max" finds HBO Max).
  - The detail adds exclusions, pooling ("becomes Ultimate Rewards when you also hold ..."), the current and announced rotating quarters, verified-by, and the **source pages**.
- **Card sources are now stored in the database:**
  - `carddata seed` writes them to `data_sources` + `field_provenance`.
  - Issuer-domain URLs are `issuer_page`; other URLs (e.g. a review used for a figure the issuer page didn't render) are the new `reference_page` kind. That needed migration `0002`, which widens the `data_sources.kind` check.
- **Wallet API:** `GET/POST/PATCH/DELETE /wallet/cards`.
  - A wallet card is a verified catalog product plus open date, status (open / closed / product changed), closed date, nickname and notes. No numbers of any kind; nicknames and notes that contain a 12–19 digit run are rejected.
  - Date rules: open date not in the future; a closed or changed card needs a closed date on or after the open date; reopening clears it.
  - Every query is scoped to the signed-in user, and another user's cards and household members return 404/422.
- **Registration** now also creates the account's primary household member ("Me") and its settings row, like the dev user.
- **Web:**
  - Cards page: search, issuer and annual-fee filters, plus "Full details" links.
  - New card detail page `/cards/[slug]`: fees, every earn rule with its fine print, exclusions, rotating quarters, credits with a yearly total, welcome offer with eligibility, pooling, sources with their kind, and **Add to my wallet**.
  - New **Wallet** page `/wallet`: add from the catalog, inline edit, remove with confirmation, and open vs. closed/changed sections.
- Shared card-text helpers moved to `apps/web/src/lib/card-format.ts` (tested).

### Card batch 2 (between steps 4 and 5)

- **25 verified cards** (17 added). Per-card discrepancies are in [DATA_DECISIONS.md](DATA_DECISIONS.md).
  - **Chase:** Sapphire Reserve, Freedom Unlimited, United Explorer, Marriott Bonvoy Boundless.
  - **Amex:** Blue Cash Everyday, Blue Cash Preferred, Delta SkyMiles Gold, Hilton Honors Surpass.
  - **Capital One:** Venture, Quicksilver.
  - **Citi:** Double Cash.
  - **Wells Fargo:** Active Cash, Autograph.
  - **Others:** Bank of America Customized Cash Rewards, U.S. Bank Altitude Go, Bilt Blue, Bilt Obsidian.
- **Not verified: Citi Custom Cash.** Citi closed it to new applicants on 2026-05-28. Its "top category" rule needs an engine rule type (planned with step 7).
- **Amex product pages render by script.** Their fees and earn rates were read from Amex's cardmember agreements and terms pages instead; welcome offers and credits come from the December datasets and are marked as such.
- **New card-data field `choice_options`:** the categories a "choose your category" card allows and how often you can change them. It is seeded to the existing `choice_category_options` table, and validated: a choice earn rule needs it. `GET /catalog/cards/{slug}` returns it, and the detail page shows "Your choice category".
- **Pooling:** Freedom Unlimited and Freedom Flex pool into Ultimate Rewards with a Sapphire Preferred or Reserve. Double Cash pools into ThankYou with a Strata Premier.
- **Not modelled yet (for step 7):**
  - first-year-only rates (BofA's 6%)
  - per-choice caps (Bilt grocery)
  - housing tiers (Bilt rent)
  - free-night awards
  - spend-unlocked credits
  - partner-restaurant networks

### Step 5 decisions (spending)

- **API:**
  - `GET /transactions`: filters `from`, `to`, `user_card_id`, `category`, `q` (merchant contains), `limit`/`offset`. Totals (count, spent, refunded) cover the whole filtered set.
  - `POST`, `PATCH`, `DELETE /transactions/{id}`.
  - `GET`/`POST /quick-add`, `DELETE /quick-add/{id}`.
- **A transaction is only:** date, amount, purchase or refund, merchant, category, an optional wallet card, and a note.
  - Amounts are entered positive; refunds are stored negative so they reverse earnings later.
  - Up to $1,000,000 per transaction; no future dates.
- **Merchant and category:**
  - Pick from the catalog (autocomplete), or type any name. A typed name that matches a catalog name or alias is linked automatically and shown with the catalog name.
  - The category fills in from the merchant (`category_source: merchant`). Choosing another records `user`, for "my card coded it differently".
  - An unknown merchant needs a category.
- **Card checks:** the card must be in your wallet and open on the purchase date. No card means "unknown card". The household member follows the card.
- **Free text** (merchant, note) rejects 12–19 digit runs (possible card numbers).
- **Quick-add:**
  - Up to 8 saved buttons (merchant, category, optional card and default amount).
  - Suggestions: merchants you used at least twice in the last 180 days that aren't saved yet.
  - Using one logs `source: quick_add`.
- **Web:**
  - **Spending** (`/spending`): quick-add buttons, the add form with an accessible merchant combobox (arrow keys, Enter, Escape), "Also save as a quick-add button", and the 10 most recent entries.
  - **Transactions** (`/transactions`): month, card, category and merchant filters, totals, paging, inline edit and delete.
  - Amounts are parsed as dollars into integer cents (`parseDollarsToCents`, tested), never floats.
- Every query is scoped to the user; another user's transactions, cards and presets return 404/422.

### Step 6 decisions (recurring bills)

- **API:** `GET/POST /recurring`, `PATCH/DELETE /recurring/{id}`.
  - Fields: merchant (catalog or typed), category (from the merchant by default), amount, frequency (weekly, every 2 weeks, monthly, every 3 months, yearly), first charge date, card.
  - `PATCH` covers amount, card, merchant, category, schedule, and `active` (pause/resume).
- **Schedule math** (`services/schedule.py`, pure and tested): monthly-type bills keep their day of month, falling on the last day of shorter months (31st → Feb 28/29).
- **Logging:**
  - On create, every charge from the first charge date through today is logged right away (back-fill allowed up to 2 years).
  - The **`materialize_recurring_expenses`** ARQ job runs hourly (minute 7, also at worker start-up) and logs whatever has come due in each user's own time zone, catching up missed runs.
  - **Idempotent:** the unique index `(recurring_id, recurring_period)` plus `INSERT … ON CONFLICT DO NOTHING`. Running twice never double-logs (tested).
- **Edge cases:**
  - Pausing stops logging; resuming continues from the next charge without back-filling the pause.
  - Changing the schedule continues from today.
  - Deleting keeps the logged transactions.
  - A charge date when the card is closed or not yet open is logged as "unknown card".
- **"Better card" flag** (`advice`): when a bill's card earns only its base rate for that merchant/category, and another open wallet card would earn more, the bill shows the better card, both rates in cents of value per dollar, the yearly gain, and the engine's reason. A bill with no card gets the best card. **The web app offers one-click "Switch to …".**
- **Rewards engine on real data (first part of step 7):** `services/engine_loader.py` builds the pure engine's inputs from the database:
  - every effective-dated earn rule, cap, exclusion, rotating quarter and pooling rule;
  - the user's wallet with rotating activations and choice selections;
  - point values with user overrides.

  The advice uses it, so cap usage so far isn't considered yet; step 7 adds that.

- **Web:** new **Recurring** page (`/recurring`): add form, list with the next charge, the card, a monthly total, the better-card note with a Switch button, edit (amount, card), pause/resume, and remove.

### Step 7 decisions (engine on real data)

- **Engine loader** (`services/engine_loader.py`, built in step 6) plus **`services/rewards.py`**:
  - Every transaction up to a date is scored in date order, so caps are used exactly as you used them.
  - The cap ledger now also feeds the recurring-bill advice: a card whose bonus cap is used up isn't suggested at its bonus rate.
- **Rotating activation:** `PUT`/`DELETE /wallet/cards/{id}/activations/{year}/{quarter}`. Wallet cards list this quarter and announced quarters with categories, the deadline and your activated flag. The web Wallet shows a checkbox per quarter ("I activated this with the issuer").
- **Choice pick:** `PUT /wallet/cards/{id}/choice`, validated against the card's `choice_options`.
  - Effective-dated: a first pick counts from the card's open date, later changes from today, and a same-day change replaces.
  - The web Wallet shows a "Your choice category" picker with how often the issuer allows changes.
- **Your point values:** `GET`/`PUT /me/valuations` returns our default, its source, your override and the effective value.
  - Overrides are 0–10¢. Cash programs stay at 1¢.
  - `null` clears an override.
  - The UI arrives with Settings in step 10.
- **New earn-rule conditions** (migration `0003`; carddata, engine and seed):
  - `min_transaction_cents`: Peloton's "over $150" on Sapphire Preferred and Reserve, stored as 15,001 cents.
  - `intro_months`: Bank of America Customized Cash now has a 6% choice rule for the first 12 months after opening, next to the ongoing 3%.
- **`transactions.via_portal`** (migration `0004`) plus a "Booked through the card's travel portal" checkbox. Portal rates (Chase Travel 5x, Capital One Travel 10x) now apply to logged spending. The engine reads it as "through that card's own portal", so "optimal" means "had you booked through the better card's portal".
- **Real-card golden scenarios** (`tests/golden/real_*.yaml`, `catalog: true`, `as_of` date):
  - Cards covered: Amex Gold caps and the superstore exclusion; Sapphire Preferred merchant vs. category and online-only groceries; Freedom Flex pooling with a Sapphire; Discover rotating activation; Amex Platinum's $500k flight cap; Venture X portal rates.
  - **`carddata validate` now fails if a real-card scenario no longer matches the verified catalog** (earn rules, caps, rotating quarters, default point values), so a data change can't silently break the engine's expectations.
  - There is also a made-up-card scenario for the intro and minimum-purchase conditions.
- **Same-day corrections:** `carddata seed` lets rows that start on a card's current verification date be corrected in place (older history stays append-only). `review` and `validate` now include `intro_months` in a rule's identity.
- **Still not modelled** (recorded in DATA_DECISIONS.md): see the follow-up below.

### Step 8 decisions (rewards dashboard)

- **`GET /rewards/summary?from&to&group_by=month|category|card`**, chart-ready:
  - Totals plus one group per month (every month in the range, in order), per category or per card (largest first; "Card not recorded" for unknown cards).
  - Figures per group: net spend, earned, optimal, missed (whole cents of value at your point values), and the transaction count.
  - `unknown_card_count` is returned too.
- **`GET /rewards/missed?from&to&limit`**: purchases where another wallet card would have earned more, biggest first. Each comes with the better card, the engine's reasons (rate, cap room, notes) and notes on the card you used (e.g. "Activate 2026 Q4 ...").
- **Both use `services/rewards.score_user`**, so the numbers are the engine's:
  - Everything up to the range end is scored in date order, so caps from earlier months count.
  - Only the range is reported.
  - Ranges: the default is this month and the five before it, in your time zone; at most about three years; `from` must not be after `to`.
- **Rounding:** each group and the totals are rounded to whole cents separately (half up), so groups can differ from the total by a cent.
- **Web dashboard (`/`):** this replaces the SAMPLE chart. It has:
  - totals: Earned, Missed, Captured % and Spending
  - a stacked earned/missed chart by month
  - a breakdown by card (with card colors) or category
  - the top 10 misses
  - an unknown-card notice, and an empty state that links to Wallet and Spending

  Its queries sit under the transactions cache key, so logging spending refreshes it.

### Step 10 decisions (Settings)

- **Theme is saved to the account:** `GET`/`PATCH /me` now include `theme` (`system`, `light` or `dark`), stored in the existing `user_settings` table (no migration). A missing settings row is created on first read.
  - Web: Settings and the header's theme menu save it (when signed in) and apply it in the browser.
  - `ThemeSync` applies the saved theme on load, so it follows you to another device.
  - Signed out, it's browser-only.
- **Web `/settings`** ("Settings" in the header):
  - **Appearance.**
  - **Time zone:** every IANA zone, plus "Use this device's". Saving refreshes anything that depends on "today".
  - **Point values** (`/me/valuations`): each points or miles program's default and source, and your override (0–10¢, empty = default). Only changed values are sent; "Reset all to defaults" is there too. Cash programs stay at 1¢.
- **Account** keeps name, email, export and delete. Its time-zone box moved to Settings.

### Step 9 decisions (best-card lookup)

- **`GET /rewards/best-card?merchant=&category=&amount_cents=&portal=`** (the brief's `/rewards/best-card`):
  - Needs a merchant or a category. A merchant defaults to its catalog category; a category you pick overrides it, but the merchant's catalog coding still drives exclusions.
  - The amount defaults to $100.
  - Ranks the cards open today in your time zone, best first.
- **Everything logged so far counts:** the lookup scores your spending up to today first, so caps used this period, rotating activations, choice picks, automatic top categories and Bilt housing ratios all apply.
- **Per card:** the value in whole cents, cents per dollar, the effective multiplier, the program the points land in (after pooling), and reasons, such as "3x on Dining", "$100 of $500 cap left", "then $100 at 1x", exclusions and activation notes.
- **Notes:**
  - when your category differs from the merchant's usual coding
  - when the merchant's coding confidence isn't high
  - when no open card earns anything
  - when the wallet is empty
- **Readable reasons:** engine labels use catalog slugs. Lookups and the dashboard's misses now show names ("3x at Netflix", "on Online groceries").
- **Web `/best-card`** ("Best card" in the header):
  - quick picks (Dining, Groceries, Gas, Travel, Costco, Amazon)
  - merchant autocomplete, a category override, the amount and a portal checkbox
  - ranked cards with a "Use this" badge and the disclaimers

  It sits under the transactions cache key, so logging spending refreshes cap room.

### Follow-up research: terms that weren't modelled (2026-12-13)

Details and sources are in [DATA_DECISIONS.md](DATA_DECISIONS.md). Migration `0005`.

- **Now modelled:**
  - **Choice rules limited to one category** (Bilt Obsidian: 3x grocery capped at $25k a year, 3x dining uncapped).
  - **Spend-ratio tiers** (`ratio_tiers`; Bilt housing 0.5x–1.25x from your other spend this cycle).
  - **Automatic top category** (`change_frequency: automatic`; engine-ready for Citi Custom Cash, which stays unverified). The wallet shows it as automatic and rejects a manual pick.
  - **`lifetime` cap period** (Peloton's $5,000 offer limit).
  - **Spend-unlocked credits** (`unlock_spend_cents`: Sapphire Reserve $75k, United Explorer and Delta Gold $10k).
- **How cycle-dependent terms work:** `domain/cycles.py` derives each card's cycle state from its own transactions before scoring. A billing cycle is treated as a calendar month, because we don't store statement dates. What-ifs are conservative: an automatic card only pays its bonus on its actual top category.
- **Seed:** a same-day correction can now drop rows dated on the verification day.
- **Still not modelled:**
  - Bilt's 250-point housing floor and the legacy Bilt Cash option
  - Bilt partner restaurants (no public list)
  - free-night awards (Phase 2 fee checks)
  - Amex Platinum 2x car rentals and cruises (unconfirmed)
- **Golden scenarios:** `real_bilt_obsidian` and `auto_top_and_lifetime_cap`.

### Proposed order

**Scope (brief Section 15):** 4.1 core tracking (except CSV import), 4.2 point valuations, caps, rotating and best-card, auth accounts mode (built, tested, off by default), legal draft pages, credits page.
**Done when:** you can track a month of real spending across your cards locally and see earned vs. missed correctly.

Approved plan order:

1. **Plan** for Phase 1, plus questions. **[CHECKPOINT]**
2. **Catalog for your wallet:**
   - Verify the cards you actually hold first, then the most common ones (about 20–25 in total), with research and a discrepancy log as in step 11.
   - Rotating calendars for Q1 2027 (Freedom Flex, Discover it).
   - Grow the merchant catalog toward ~200 merchants (brief 9.5.4), with default categories and confidence.
3. **Accounts-mode auth endpoints:**
   - Register, email verification (Mailpit locally), login, logout, sessions, password reset, rate limiting.
   - Fully tested and off by default (`AUTH_MODE=dev_local` stays the local default).
4. **Wallet:** API plus web UI to search the catalog and add cards with open date, status, nickname and notes. No numbers of any kind. **[CHECKPOINT]**
5. **Transactions:**
   - Manual logging: date, amount, card, merchant autocomplete, category auto-filled from the merchant and overridable.
   - Quick-add for frequent merchants.
   - Refunds.
6. **Recurring bills:** a daily ARQ job that logs each period exactly once, plus the "charged to a base-rate card when a better card exists" flag.
7. **Rewards engine wired to real data:**
   - Load effective-dated rules, caps, exclusions and pooling from the database.
   - Per-user rotating activation and choose-your-category selections.
   - Per-program cents-per-point overrides.
   - New golden scenarios for the three verified cards (Amex Gold caps, Sapphire Preferred merchant vs. category precedence, Venture X portal rates). **[CHECKPOINT]**
8. **Rewards API and dashboard:**
   - Chart-ready earned vs. missed series by month, category and card (shaped in the backend).
   - Web dashboard with real data replacing the SAMPLE chart.
9. **Best-card lookup:** "which card for Costco / dining / gas?", using caps already used this period, activation, merchant coding and exclusions. API plus web page.
10. **Settings:** point valuations (default vs. your override), timezone, theme.
11. **Wrap-up:** a month of your real spending tracked end to end, docs and LOCAL_GUIDE updated, CI green. **[CHECKPOINT]**

Mobile core flows are Phase 3. The hello screen stays as is, but the shared API client grows with each step, so Phase 3 starts from a working client.

---

## Phase 2: Planning (✅ complete, 2026-12-20)

**Scope (brief Section 15):** card explorer, fit, what-if, ecosystem, planner, household, credits, sign-up bonus, fee check, merchant reports, data reports, changelog, admin, CSV import. TOTP was moved here from Phase 1. Phase 1 carry-overs are listed under step 11 above.
**Done when:** recommendations come with clear "why" explanations, and golden scenarios cover the planner.

### How the work runs: a lead plus parallel agents

I act as the **lead**: I plan, set file boundaries, review every change, integrate, run the full checks and own the docs. Up to **three agents** build in parallel per wave on pieces that don't depend on each other.

- **Isolation:** each agent works in its own git worktree on a temporary local branch.
  - I review the diff line by line, rebase it onto `main` and fast-forward `main`. The commits land directly on `main`, as Conventional Commits.
  - Branches are never pushed, and there are no pull requests.
  - **This is a workflow deviation from "commit directly on main"; it needs your OK.**
- **No collisions:**
  - Every agent gets its own test database (`rewards_test_<agent>`, via `TEST_DATABASE_URL`) and its own Redis DB index.
  - The lead **reserves migration numbers** per agent in advance (`0007`, `0008`, ...), so the chain never forks.
  - Shared hotspots are edited **only by the lead at merge time**: `models/__init__.py`, `api/v1/__init__.py`, the site header, the generated API client, and PROGRESS/RUNNING/LOCAL_GUIDE.
- **Every agent must pass the same gates before handing back:**
  - ruff, mypy, eslint, tsc
  - its tests, plus golden scenarios for every engine change
  - `carddata validate` for data
  - a short report of decisions and anything it could not verify

  Research follows the existing rule: issuer site first, every discrepancy logged in DATA_DECISIONS.md.

- **Lead verification on each merge:**
  - The full suite on `main` with `REQUIRE_DB=1`, the web build and the client drift check.
  - Hand-checking new golden numbers, and running the affected flows against the running API.
  - CI green before the next merge.

### Wave A: foundations (3 agents in parallel)

| Agent                        | Builds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Touches only                                                                                      |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| **A1 · Engine**              | Pure domain modules (brief 8.7–8.11), each with unit tests and golden scenarios: `fees.py` (annual fee check, simple and "beyond next-best"; fee date from the open date), `credits.py` (periods, used/left, next reset; cardmember vs. calendar), `signup_bonus.py` (deadline, progress, needed vs. average pace, on-track/at-risk), `fit.py` (overlap %, new categories/programs, pooling unlocks, cap-aware marginal value − fee, first-year extras) and what-if built on it (< 200 ms for a typical wallet, with a benchmark test), `ecosystem.py` (pooling value). Includes free-night awards valued in points for the fee check (Phase 1 carry-over). | `apps/api/src/app/domain/`, `tests/golden/`, domain tests                                         |
| **A2 · Data**                | Issuer rules (brief 7.5): research and verify the four starter rules, add the other major ones (e.g. Amex 1-in-5 / 2-in-90, Citi 1-per-8/65, Barclays 6/24, BofA 2/3/4, U.S. Bank sensitivity), each with sources and a confidence level. **Transfer partners** for the verified programs (open-points, ODbL, credited) and **product-change paths** for the verified cards. Carry-overs: re-verify Amex Platinum 2x and Citi Custom Cash (if terms can be found).                                                                                                                                                                                          | `card-data/`, `tools/carddata/` (+ tests), DATA_DECISIONS.md                                      |
| **A3 · Community and admin** | Merchant coding reports and data reports (`POST /reports/merchant`, `/reports/data`), with a "Report outdated or incorrect data" button on card and merchant views. Admin moderation queues (`/admin/...`; accepted merchant reports update the mappings) and admin pages, including a read-only card-data review status. Public **data changelog** (`GET /changelog`, from `changelog.yaml`) with in-app notices for holders of an affected card. **TOTP** for accounts mode (the table exists; enroll, verify, recovery codes). Migration `0007`.                                                                                                         | `services/`, `api/v1/` (new routers), `apps/web` pages for reports/admin/changelog, auth for TOTP |

**[CHECKPOINT]** after Wave A is merged: engine numbers, data research summary, admin/report screens.

### Wave A results (merged 2026-12-14) **[CHECKPOINT]**

- **A1 · Engine** (`app/domain`): pure modules with unit tests, plus 8 hand-computed golden scenarios. Existing goldens are unchanged.
  - **Fee check:** simple, and beyond next-best; trailing 12 months and cardmember year; fee dates from the open date; downgrades ranked.
  - **Credits:** calendar and cardmember periods, used/left/next reset, spend-unlocked.
  - **Sign-up bonus:** net progress, required vs. average pace, on track / at risk.
  - **Fit and what-if:** cap-aware best-card simulation, overlap %, category gains, new programs, pooling unlocks, first-year extras at 50% credit usage. About 80–115 ms on a 6-card, 1,500-transaction wallet.
  - **Ecosystem view.**
  - **Household pooling:** same member, unless the rule allows household pooling.
- **A2 · Data** (details in DATA_DECISIONS.md):
  - **Cards:** 10 more verified, 35 in total: Freedom Rise, IHG Premier, Southwest Plus, United Quest, World of Hyatt, VentureOne, Autograph Journey, BofA Premium Rewards and Travel Rewards, Altitude Connect.
  - **Carry-overs:** Amex Platinum's 2x prepaid car rentals confirmed. Citi Custom Cash still unverified (no terms published).
  - **Issuer rules:** 38 (31 verified) with typed params and a new `not_while_holding` type.
  - **Transfer partners:** 95 rows across 6 programs (18 partner programs added), cross-checked against open-points with `carddata transfers`.
  - **Product-change paths:** 14.
  - **Household sharing:** researched for 21 programs. Chase allows one household member; Amex only authorized users; Citi and Wells Fargo ended sharing in 2026.
  - **Point awards** (free nights and anniversary points) for 6 cards.
  - **New category** `fitness_clubs` (World of Hyatt).
  - **Migration `0008`.**
- **A3 · Community and admin** (migration `0007`):
  - **Reports:** merchant coding and data reports (rate-limited; repeats update your open report). A merchant page with confirmed codings.
  - **Admin:** queues (3+ matching reports put a group first; accepting confirms a card or network coding) and read-only card-data status.
  - **Changelog:** `changelog.yaml` is loaded by `carddata seed`. Public `/changelog`, with notices for card holders.
  - **TOTP 2FA** with recovery codes (accounts mode).
- **Lead:**
  - Rebased and reviewed each branch, and ran the full suites per branch with the database.
  - Wired the new engine inputs in `engine_loader`: fees, credits, public sign-up bonuses, point awards, the pooling `household` flag and wallet-card member ids, all backfilled like earn rules.
  - Migrated and seeded the dev database. `pnpm replay:month` still matches to the cent.
- **Flagged:**
  - Additive schema beyond the brief: report resolution fields, `mfa_recovery_codes`, `card_point_awards`, household-sharing columns, and transfer/product-change details.
  - Merchant reports need a catalog merchant.
  - Hilton Surpass's free night (no points cap) is valued at 148,750 points (Frequent Miler's 175k practical cap × 0.85).
  - U.S. Bank points are valued at 1.55¢, but Altitude Go/Connect points redeem at about 1¢. This needs a decision.
  - The best-card lookup doesn't use confirmed merchant codings yet (Wave B).

### Wave B: features on top of Wave A (3 agents in parallel)

| Agent                          | Builds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Depends on |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| **B1 · Recommendations**       | `POST /recommendations/fit`, `/what-if`, `GET /recommendations/ecosystem`. **Card explorer** (catalog browse with transfer partners, issuer rules and sources on the detail page). **Fit analysis** page with plain-language "why". **What-if simulator** (add/remove cards; values update live). **Ecosystem view.** 2–3 quick prototypes of the overlap visual (brief 17.8) for you to choose from.                                                                                                                                                                           | A1, A2     |
| **B2 · Planner and household** | Issuer-rule evaluators (`domain/planner/`, data-driven, never hard-coded). `GET`/`PUT /planner/profile` (score range, loan pause and its window, max new cards per year, spacing). `GET`/`POST /planner/applications`. `GET /planner`: a 12–24 month timeline per household member with "why" and "why not now". Household members (`/household/members`; each member has their own cards, 5/24 and plan; pooling follows your answer to brief 17.5). **Planner golden scenarios** (5/24 block, mortgage pause, bonus not reachable, Amex once-per-lifetime). Migration `0008`. | A1, A2     |
| **B3 · Trackers and import**   | `GET /cards/{id}/fee-check`, `/credits` (plus marking credits used), `/signup-bonus` (plus starting a tracker). Unused credits count toward "missed value". Web pages for each, linked from the wallet. **CSV import** (`POST /transactions/import`): normalized rows only, a preview with category auto-fill, duplicate detection, undo by import batch. Migration `0009` if needed.                                                                                                                                                                                           | A1         |

**[CHECKPOINT]** after Wave B is merged.

### Wave B results (merged 2026-12-14) **[CHECKPOINT]**

- **B1 · Recommendations:**
  - `/recommendations/fit`, `/what-if` and `/ecosystem` per household member, on the last 12 months or a yearly budget. Only verified personal cards can be candidates.
  - **Card explorer:** transfer partners (card-specific ratios), issuer rules that apply, product changes, point awards, household sharing, sorting.
  - **Pages:** `/fit`, `/what-if` (live), `/ecosystem`, and `/dev/overlap` with three overlap prototypes for you to choose from (brief 17.8).
- **B2 · Planner and household** (migration `0009`):
  - **Engine:** issuer-rule evaluators in `domain/planner/`, driven only by rule data. Unverified rules become cautions, not blocks.
  - **Plan:** a 12/24-month plan per member with loan pause, yearly limit, spacing and bonus reachability, plus "why" and "why not now".
  - **Tests:** five planner golden scenarios.
  - **API:** profile, applications and household endpoints. A card's holder can be changed, and its spending moves with it.
  - **Pages:** Planner and Household.
- **B3 · Trackers and import** (migration `0010`):
  - **Trackers:** fee check (with downgrades), credits (usage per period, overview) and sign-up bonus tracker (targeted offers, received date) per wallet card. Unused credits appear in the rewards summary as `unused_credits_cents`.
  - **CSV import:** browser parsing, preview, duplicate flags, undo by batch.
  - **Confirmed merchant codings** now drive the best-card lookup and recurring advice (`rank_cards(category_overrides=...)`, plus a golden scenario).
- **Lead:**
  - Rebased each branch, resolved the additive conflicts, chained `0010` after `0009`, and ran the full suites per merge (455 API tests at the end).
  - Migrated the dev database. Smoke-tested every new endpoint against the replayed November month: fit, what-if, ecosystem, planner (4 picks in 12 months at 90-day spacing), fee check, credits, bonus, household and unused credits.
- **Flagged:**
  - Planner values are household-level: each member's plan is computed separately, so two members may be advised the same card.
  - An unreachable bonus isn't counted; the card isn't hidden.
  - The planner is greedy month by month.
  - Card data has no score ranges yet, so that filter never applies.
  - The planner ranks by value, so hotel cards with big bonuses can rank high.
  - Nobody has looked at the new pages in a browser yet.

### Wave C results (2026-12-20) **[CHECKPOINT]**

- **Overlap visual:** your choice, design C (cents per dollar by category, now vs. with the card), with design A's summary: overlap %, where the card beats your best card, what it adds, and which card already covers the rest. The prototypes page is gone.
- **Dashboard:** shows unused statement credits (links to the credits overview).
- **Engine explanations:** use display names (`EngineContext.names`, filled by the loader). The API's string patching was removed.
- **Member picker:** the fit and ecosystem pages pick from every household member (`/household/members`).
- **Household test:** a two-member household runs end to end: add a member, move a card, pooling through their card under a household rule, fit and what-if per member, and the planner per member (`tests/db/test_household_flow.py`).
- **Fixed with your report (2026-12-14):** lifetime caps crashed card listings. A live sweep of every endpoint over the real 35-card catalog now runs clean.
- **ADRs:** [0005](adr/0005-data-driven-issuer-rules.md) (issuer rules as data), [0006](adr/0006-parallel-agent-workflow.md) (parallel agents, lead integration).

### Done criteria (brief Section 15)

**"Recommendations come with clear 'why' explanations; golden scenarios cover the planner."**

| Check                              | Evidence                                                                                                                                                                                                                              |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Recommendations explain themselves | Fit, what-if, ecosystem, planner (why / why not now), fee check, credits and bonus trackers all return plain-language reasons with display names. The best-card lookup and recurring advice keep theirs.                              |
| Golden scenarios cover the planner | Five hand-computed planner scenarios (5/24 block, mortgage pause, unreachable bonus, once-per-card and cooldown, two-member household) plus fee/credit/bonus/fit/what-if/ecosystem/pooling scenarios. All existing goldens unchanged. |
| Scope (brief 15)                   | Card explorer, fit, what-if, ecosystem, planner, household, credits, sign-up bonus, fee check, merchant reports, data reports, changelog, admin, CSV import, and TOTP (moved from Phase 1).                                           |
| Tests and CI                       | 457 API, 65 carddata, 61 web tests; CI green on every Phase 2 push.                                                                                                                                                                   |

**Carried into Phase 3 and later:**

- **Data:** score ranges in card data (the planner's score filter is ready); Bilt's 250-point floor and Bilt Cash option; Citi Custom Cash (still no published terms).
- **Planner:** it is greedy month by month. Members are planned separately, so both may be advised the same card.
- **Untested on your side:** the new pages haven't been checked by you on a phone yet.
- **Tooling:** Node >= 22.22.

<details><summary>Wave C plan (as proposed)</summary>

### Wave C: integration and wrap-up (lead)

- End-to-end checks:
  - a household with two members runs through fit → what-if → planner, using the real catalog
  - a replay script like `replay:month` for the planner's golden scenarios
- The dashboard's "missed" gains unused credits.
- Docs, LOCAL_GUIDE, ADRs (issuer-rule evaluators, the parallel workflow), CI green. **[CHECKPOINT]**

</details>

### Decisions (approved 2026-12-13)

1. **Parallel workflow approved:** temporary local worktree branches, never pushed and no PRs, rebased onto `main` by the lead.
2. **Household pooling:** researched per program and implemented properly. Where an issuer allows pooling or transferring points to household members, the engine pools across those members and the card shows it. Otherwise pooling stays within one member.
   - Data and research: A2 (with schema, migration `0008`). Engine: A1. Display: B1/B2.
3. **Planner defaults:** pause 6 months before a loan, 4 new cards a year at most, 90 days between applications.
4. **Ten more verified cards** (A2), popular cards from issuers we already cover.
5. **Overlap visual:** 2–3 quick designs in B1; you choose one.

Reserved migrations: `0007` (A3: reports, admin, TOTP), `0008` (A2: household pooling data), `0009`+ for Wave B.

### Questions (answered above)

1. **Parallel workflow:** OK to use temporary local branches in worktrees (never pushed, no PRs; rebased onto `main` by me)?
2. **Household pooling (brief 17.5):** keep the default, pooling only within one member unless the issuer allows household pooling (e.g. Chase UR to a household member, Amex not)?
3. **Planner defaults:**
   - loan pause: 6 months before the loan date
   - max new cards: 4 a year
   - minimum spacing: 90 days between applications

   Change any?

4. **More verified cards** for the explorer and planner? Suggestion: about 10 popular cards from issuers we have, chosen by A2.
5. **Overlap visual (brief 17.8):** prototypes in B1, as the brief asks. OK?
