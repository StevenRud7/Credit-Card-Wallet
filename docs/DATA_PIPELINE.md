# Card data pipeline

Specification: PROJECT_BRIEF.md Section 9. Tool: `tools/carddata` (run from `tools/carddata`: `uv run carddata <command> --help`).

```
 approved upstream repos ──fetch──▶ upstream/ (+ manifest.json: SHA, license hashes)
                                        │
                                     import (adapter + mappings/*.yaml)
                                        ▼
                         drafts/<issuer>/<slug>.yaml   (merged proposal + every source's
                                        │               normalized values + provenance)
                                    reconcile
                                        ▼
                               review/REVIEW.md  ── you read it, check issuer pages
                                        │
                                  review <slug>   (pick sources for conflicts, add issuer URL)
                                        ▼
                         catalog/cards/<issuer>/<slug>.yaml  (verified)
                                        │
                          validate ─▶ build (dist/catalog.json) ─▶ seed (Postgres)
```

## Commands

| Command                            | What it does                                                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `carddata fetch --all`             | Partial, sparse `git clone` of each approved source. Image blobs are never downloaded. Re-checks every license file: refuses unknown licenses and non-commercial terms (CC BY-NC, Commons Clause), and **fails if a license changed** since the last fetch (`--accept-license-change NAME` after you've read it). Writes `upstream/manifest.json`.                 |
| `carddata import <source>`         | Runs the source's adapter. US **personal** cards only (business cards are filtered but `card_kind` is supported), mapped through `mappings/<source>.yaml`. Matches cards across sources: alias → slug → issuer + normalized name → new draft. Writes drafts with field-level provenance. Unmapped values are **reported, not guessed**. Never modifies `catalog/`. |
| `carddata reconcile`               | Compares sources field by field and writes `review/REVIEW.md` + `.json`: conflicts side by side, missing fields, unmapped values, proposed changes to verified cards, and valuation suggestions.                                                                                                                                                                   |
| `carddata review <slug>`           | Shows the draft, lets you choose a source per conflict, asks for the issuer page URL(s), then moves the card to `catalog/` as `verified`. Re-verifying closes changed entries (incl. point awards) and adds new ones dated today, and logs to `changelog.yaml`. Non-interactive: `--source URL --take "annual fee=opencard" --yes`.                                |
| `carddata transfers`               | Read-only cross-check of `catalog/transfer-partners.yaml` against open-points' transfer data: partners only upstream, only here, and ratios that differ (card-specific ratios count). Unmapped upstream programs are listed.                                                                                                                                       |
| `carddata validate`                | Schema and reference checks, effective-date overlaps, the verified-card rules, no images, no tracking URLs, credits present, golden scenarios.                                                                                                                                                                                                                     |
| `carddata build`                   | Writes `dist/catalog.json` with verified cards and an `attributions` block.                                                                                                                                                                                                                                                                                        |
| `carddata seed [--include-drafts]` | Idempotent upsert into Postgres. Verified cards' effective-dated rows are append-only. Drafts (dev only) are seeded as `needs_review`.                                                                                                                                                                                                                             |
| `carddata notices`                 | Regenerates the card-data section of `THIRD_PARTY_NOTICES.md` and `card-data/ATTRIBUTION.md`.                                                                                                                                                                                                                                                                      |
| `carddata schema`                  | Regenerates `card-data/schema/*.schema.json`.                                                                                                                                                                                                                                                                                                                      |
| `carddata report-stale [--days N]` | Verified cards due for re-verification (default: weekly for `priority: top`, monthly otherwise).                                                                                                                                                                                                                                                                   |
| `carddata sync`                    | fetch → import → reconcile, plus `review/UPSTREAM_CHANGES.md` (what changed upstream). **Never publishes.** Intended to run weekly.                                                                                                                                                                                                                                |

Root shortcuts: `pnpm data:validate`, `pnpm data:build`, `pnpm data:seed`.

## Sources (re-checked at every fetch)

| Key          | Dataset                               | License                      | Status                                                                                               |
| ------------ | ------------------------------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------- |
| `opencard`   | thedavidweng/opencard-db              | code MIT; **data CC BY 4.0** | used: primary base for card records                                                                  |
| `benefits`   | tiepnv2508/us-credit-card-benefits    | MIT                          | used: credits, sign-up bonuses, cross-checks                                                         |
| `openpoints` | momentmaker/open-points               | code MIT; **data ODbL 1.0**  | used: travel cards (fees, earn, public offers) with dated history; credit "Data: open-points (ODbL)" |
| `bonuses`    | andenacitelli/credit-card-bonuses-api | MIT **+ Commons Clause**     | **excluded**: the Commons Clause forbids selling; treated like a non-commercial license              |

Optional sources from the brief (`cardfacts`, `card-data`) aren't wired yet. Excluded forever: `cwasley/earnrate` (CC BY-NC), `fuermosi777/rewards` (no license), and any images or logos.

## Mapping files (`tools/carddata/mappings/`)

- `opencard.yaml`: statuses, networks, cap periods (ambiguous ones get a review note), currency → program rules, and the **label classifier**. Free-text earn labels are processed in this order:
  1. Exclusion phrases are extracted (e.g. "excluding Target and Walmart" → `superstores`).
  2. Brand-specific, intro-rate, auto-top-category or payment-method labels are **reported**.
  3. Special types: rotating, choice, portal.
  4. Category keywords. A parent category drops its children (travel covers airfare).
- `benefits.yaml`: issuers, id prefixes, currencies, categories, channels, credit frequencies.
- `openpoints.yaml`: statuses, networks, categories, cap periods, program ids, and per-card program overrides. The adapter rebuilds each card's current state by replaying its dated change events (only those in force today that apply to new applicants). A co-brand card's "direct" airline/hotel rate is reported as brand-specific.
- `card-aliases.yaml`: manual cross-source matches.

To reduce `REVIEW.md` noise, improve these files. Never "fix" mappings by guessing.

## Merge precedence

Precedence is opencard-db, then open-points, then us-credit-card-benefits for name, issuer, network, program, fees, FX fee and earn rules. us-credit-card-benefits is primary for statement credits. The sign-up bonus comes from whichever source has the newest `as_of`. A points bonus is aligned to the card's program, with a note.

## Draft vs. verified

Drafts carry `upstream:` (each source's normalized view) and `draft_notes:`. Verified cards never do. Imported effective dates start at the upstream `last_verified` date. Review them when verifying.

### Verifying a card

1. Open the issuer's product page, and its terms page if the product page is unclear.
2. Edit the draft so every field matches the issuer:
   - Set effective dates to the verification date.
   - Remove the `upstream:` and `draft_notes:` blocks.
   - Set `provenance` to `issuer`.
   - Add any new categories to `catalog/categories.yaml` and merchants to `catalog/merchants/*.yaml`.
3. Log every disagreement between the sources and the issuer, with your choice, in [DATA_DECISIONS.md](DATA_DECISIONS.md).
4. Run `uv run carddata review <slug> --source <issuer URL> --yes`. This moves the card into `catalog/cards/<issuer>/` as `verified` and deletes the draft. Re-verifying a card that is already verified closes old rows and logs the changes to `changelog.yaml`.
5. Run `carddata validate`, then `build`, then `seed`.

**"Choose your category" cards** use a `choice` earn rule plus `choice_options` (the categories that can be picked, and `change_frequency`: monthly, quarterly, anytime or annually). `validate` rejects a choice rule without options. Users record their pick per wallet card.

**Points-valued awards** (anniversary free nights, anniversary points, spend-unlocked nights) go in `point_awards` (`points`, `reset_basis`, optional `unlock_spend_cents`); a free night is valued at its points cap. **Pooling** rules take `household: true` when the issuer lets the points move to a household member's qualifying card.

**Reference files with research** (2026-12-13):

- `issuer-rules.yaml`: `params` have a fixed shape per `rule_type` (see the file header); every rule has `effect`, `confidence`, `sources`, `last_reviewed_on`, and `notes` for anything unconfirmed. Card lists may name drafts.
- `transfer-partners.yaml`: each row needs `sources`; `requires_any` limits a ratio to holders of certain cards (Chase's Hyatt ratios). Every partner program needs a default valuation.
- `product-change-paths.yaml`: `kind`, `confidence` and `sources`; both cards must be verified and from the same issuer.
- `programs.yaml` `household_sharing`: who can receive points (`none` / `authorized_users` / `household` / `anyone`), limits, fees and sources.

Default point values (`catalog/valuations.yaml`) are the median of three published tables. The method and per-program choices are in DATA_DECISIONS.md.
