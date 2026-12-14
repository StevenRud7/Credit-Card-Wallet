# Golden scenarios

Each `*.yaml` file describes a wallet, transactions, and the engine's **expected** output. They run in `pytest` (`tests/golden/test_golden.py`) and, from step 10, in `carddata validate`. No catalog data change can merge if it breaks one.

These scenarios use **made-up test cards**. They exercise engine behavior, not real issuer terms.

## Format

```yaml
name: rotating-cap
description: what this proves
programs: # slug -> program; cpp is cents per point
  cash: { kind: cash, cpp: "1" }
categories: # slug -> parent slug (null = top level)
  groceries: null
cpp_overrides: # optional user overrides
  cash: "1.1"
cards: # slug -> card terms (effective-dated fields accept valid_from/valid_to)
  flex:
    name: Flex
    program: cash
    earn:
      - { type: rotating, multiplier: 5, cap_group: q5, requires_activation: true }
      - { type: category, category: dining, multiplier: 3 }
      - { type: merchant, merchant: costco, multiplier: 2 }
      - { type: portal, category: travel, multiplier: 5 }
      - { type: base, multiplier: 1 }
    cap_groups:
      - { key: q5, amount_cents: 150000, period: quarter, rate_after_cap: 1 }
    exclusions: [{ category: superstores }]
    rotating: [{ year: 2026, quarter: 4, categories: [groceries] }]
    pooling: [{ pools_into: ur, requires_any: [sapphire] }]
wallet:
  - {
      id: A,
      card: flex,
      opened_on: 2025-01-01,
      activations: ["2026-Q4"],
      choices: [{ category: gas, valid_from: 2026-01-01 }],
    }
transactions:
  - {
      id: t1,
      date: 2026-10-05,
      amount_cents: 100000,
      category: groceries,
      merchant: kroger,
      merchant_category: groceries,
      portal: false,
      card: A,
    }
expect:
  transactions: # value in cents (Decimal strings), compared exactly
    t1: { earned: "5000", optimal: "5000", missed: "0", best_card: A }
  totals: { earned: "5000", optimal: "5000", missed: "0" }
  best_card: # queries use cap usage from transactions up to the query date
    - query: { date: 2026-10-06, category: groceries, amount_cents: 10000 }
      ranking: [A]
      top_value: "500"
      reasons_include: ["activated"]
      card_reasons_include: { A: ["cap left"] }
      coded_as: { A: groceries } # optional: confirmed merchant codings (card id -> category)
```

Required starter cases (PROJECT_BRIEF.md 8):

- rotating 5% cap crossing, activated vs. not: `rotating_cap.yaml`
- cardmember-year cap reset: `cardmember_year_cap.yaml`
- exclusion (groceries at a superstore): `exclusion_superstore.yaml`
- pooling unlock: `pooling_unlock.yaml`
- rule change mid-year: `rule_change_midyear.yaml`
- refund: `refund.yaml`
- 5/24 block and mortgage pause: `planner_524_block.yaml`, `planner_mortgage_pause.yaml`

## Phase 2: value and planning blocks

Cards can also have `fees`, `credits`, `signup_bonuses` and `awards`, and pooling rules can set `household: true`. Wallet cards can name a `member`; a top-level `member: p1` scores that member's cards, and the other members' cards only unlock household pooling.

```yaml
cards:
  premium:
    fees: [{ annual_fee_cents: 25000, first_year_fee_cents: 0 }]
    credits:
      - {
          key: dining,
          name: Dining,
          amount_cents: 1000,
          frequency: monthly, # quarterly | semiannual | annual | every_n_years (+ every_n_years: 4)
          reset_basis: calendar, # or cardmember_year
          unlock_spend_cents: 1000000, # optional
        }
    signup_bonuses: [{ points: 60000, program: ur, min_spend_cents: 400000, window_days: 90 }] # or cents: 25000
    awards: [{ key: night, name: Free night, program: hotel, points: 30000 }]
    pooling: [{ pools_into: ur, requires_any: [sapphire], household: true }]
wallet:
  - { id: FR, card: freedom, opened_on: 2025-01-01, member: p1 }
```

Each block below is a list. An item mixes inputs (`card`, `as_of`, ...) with expected values. An expected value names a result field, with or without its `_cents` suffix (`net` checks `net_cents`). Money is compared exactly as a Decimal, dates as ISO dates. Unknown names fail. `reasons_include` checks substrings of the reasons. `fit`, `what_if` and `ecosystem` use the scenario's transactions, or a `profile` (category -> yearly cents) when given.

| Block          | Inputs                                                                                                                  | Checks (examples)                                                                                                                                                                                         |
| -------------- | ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fee_check`    | `card`, `as_of`, `credits_used` (`credit`, `period_start`, `cents`), `awards_used`, `downgrade_to` (slugs), `usage_pct` | `next_fee_date`, `next_fee`, `trailing_12_months` / `cardmember_year` (`start`, `rewards`, `marginal_rewards`, `credits`, `awards`, `fee`, `simple_net`, `net`), `downgrade_ranking`, `downgrades.<slug>` |
| `credits`      | `card`, `as_of`, `credits_used`                                                                                         | `keys`, `credits.<key>` (`period_start`, `period_end`, `used`, `left`, `locked`, `year_spend`)                                                                                                            |
| `signup_bonus` | `card`, `as_of`                                                                                                         | `deadline`, `progress`, `remaining`, `days_left`, `required_daily`, `average_daily`, `projected`, `status`, `value`                                                                                       |
| `fit`          | `candidate` (slug), `as_of`, `profile`, `usage_pct`                                                                     | `overlap_pct`, `marginal_rewards`, `steady_state_net`, `new_categories` (category -> gain), `new_programs`, `pooling_unlocks`, `first_year_extras`, `first_year_net`                                      |
| `what_if`      | `as_of`, `add` (slugs), `remove` (wallet ids), `profile`, `usage_pct`                                                   | `before` / `after` (`rewards`, `fees`, `benefits`, `net`), `overlap_pct`, `new_categories`, `lost_categories`, `new_programs`, `lost_programs`, `pooling_changes`, `net_delta`                            |
| `ecosystem`    | `as_of`, `profile`                                                                                                      | `programs` (program -> card ids), `links`, `rewards`, `pooling_value`, `opportunities` (card id -> fields, with `into_program`)                                                                           |

Phase 2 scenarios: `household_pooling_same_member`, `household_pooling_shared`, `fee_check_feb29`, `credits_tracker`, `signup_bonus_refund`, `fit_cap_aware`, `what_if_remove`, `ecosystem_household`. Every expected number is worked out by hand in the YAML comments.

### Planner block

`planner` runs the next-card planner for one household member. Cards can name an `issuer`, a `card_kind` (default `personal`) and a `min_score_range`; wallet cards can set `counts_toward_524: false`. A wallet `closed_on` is exclusive, so the planner's last open day is the day before.

- **Inputs:** `as_of`, `member` (default: cards without a member), `horizon` (months, default 12), `profile` (default: the transactions), `candidates` (slugs), `settings` (`score_range`, `loan_date`, `loan_type`, `pause_months`, `max_new_per_year`, `spacing_days`), `rules` (as in `issuer-rules.yaml`, plus `enforced`; quote the `"on"` key, which YAML 1.1 reads as `true`), `applications` (`card` or `name`/`issuer`, `applied_on`, `result`, `bonus_received_on`).
- **Checks:** `new_cards_24`, `yearly_spend`, `picks` (in order: `card`, `apply_on`, `value`, `marginal_rewards`, `bonus`, `bonus_reachable`, `reasons_include`), `month_status` (`YYYY-MM` -> `pick` | `no_pick` | `spacing` | `yearly_limit` | `loan_pause`), `candidate_months` (slug -> month -> `allowed` | `bonus_ineligible` | `blocked`), `candidate_results` (slug -> `status`, `clears_on`, `bonus_clears_on`, `value`, `bonus_reachable`, `planned_on`, `why_not_include`, `cautions_include`).

Values are measured against every wallet card in the scenario (the household), as the API does.

Planner scenarios: `planner_524_block`, `planner_mortgage_pause`, `planner_bonus_unreachable`, `planner_once_per_card`, `planner_household_524`.
