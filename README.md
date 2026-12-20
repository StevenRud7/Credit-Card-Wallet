# Rewards Planner

Plan which credit cards to use and get, without linking any accounts. You tell the app which
cards you hold and what you spend; it shows the rewards you earned, what you missed, and the
best card for each purchase.

> **Not financial advice.** Card terms change. Verify with the issuer before applying.

## Principles

- **No account linking**: no bank or card logins, aggregators, or scraping.
- **No card numbers**: no full numbers, last 4 digits, CVVs, expiration dates, or account numbers. Credit score is stored as a range only.
- **No referral, affiliate, or tracking links.** No issuer card art or logos; cards use our own generic gradient visuals.
- **Every card shows when it was last verified** against the issuer's website.

## Repository

| Path                                        | What                                                                   |
| ------------------------------------------- | ---------------------------------------------------------------------- |
| `apps/api`                                  | FastAPI backend and the rewards engine (`app/domain`)                  |
| `apps/web`                                  | Next.js web app                                                        |
| `apps/mobile`                               | Expo (iOS and Android) app                                             |
| `packages/api-client`                       | Typed API client generated from the OpenAPI schema                     |
| `packages/design-tokens`, `packages/config` | Shared design tokens and tool configs                                  |
| `card-data/`                                | Card database (YAML): verified cards, reference data, drafts           |
| `tools/carddata`                            | CLI that imports open datasets, reviews, validates and seeds card data |
| `infra/`                                    | Docker Compose for Postgres, Redis and Mailpit                         |

## Getting started

Requirements: Node 22+, pnpm, uv, Docker.

```sh
pnpm install
uv sync --all-packages
pnpm env:init      # writes .env with random development keys
pnpm db:up         # Postgres, Redis, Mailpit
pnpm db:migrate
pnpm db:seed
pnpm data:seed     # verified cards and data credits
pnpm dev           # API :8000, worker, web :3000
```

See [docs/RUNNING.md](docs/RUNNING.md) for the mobile app, tests and troubleshooting, and
[docs/PROGRESS.md](docs/PROGRESS.md) for status.

**Status:** Phase 1 (MVP) is complete. The web app tracks your wallet, spending and recurring
bills, shows rewards earned vs. missed, finds the best card for a purchase, and lets you set
your own point values. 35 cards are verified against issuer websites. Phase 2 (planning) is complete: card fit and what-if, a next-card planner with household members, fee/credit/bonus trackers, CSV import, reports and admin moderation, and two-factor sign-in.

## Data sources and credits

Card data is curated by hand and verified against issuer websites. These open datasets are
used as draft input and cross-checks, and they're credited in the app (**Data sources &
credits** page), in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and in
[card-data/ATTRIBUTION.md](card-data/ATTRIBUTION.md):

- **Data: open-points (ODbL).** [momentmaker/open-points](https://github.com/momentmaker/open-points). Contains information from open-points, made available under the [Open Database License (ODbL) v1.0](https://opendatacommons.org/licenses/odbl/1-0/). Code is MIT.
- **opencard-db.** [thedavidweng/opencard-db](https://github.com/thedavidweng/opencard-db), data under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) by OpenCard DB contributors, modified.
- **us-credit-card-benefits.** [tiepnv2508/us-credit-card-benefits](https://github.com/tiepnv2508/us-credit-card-benefits), [MIT License](https://opensource.org/license/mit), © Min Budget LLC and contributors, modified.

Our data may differ from these sources and from the issuers' current terms. How sources
are chosen and every data decision: [docs/DATA_PIPELINE.md](docs/DATA_PIPELINE.md) and
[docs/DATA_DECISIONS.md](docs/DATA_DECISIONS.md).

## License

Code: all rights reserved (see [LICENSE](LICENSE)). Third-party data stays under its own
license, as listed above. Databases derived from open-points data are made available under
the ODbL.
