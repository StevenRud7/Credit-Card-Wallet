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
```

Required starter cases (PROJECT_BRIEF.md 8):

- rotating 5% cap crossing, activated vs. not: `rotating_cap.yaml`
- cardmember-year cap reset: `cardmember_year_cap.yaml`
- exclusion (groceries at a superstore): `exclusion_superstore.yaml`
- pooling unlock: `pooling_unlock.yaml`
- rule change mid-year: `rule_change_midyear.yaml`
- refund: `refund.yaml`
- 5/24 block and mortgage pause: Phase 2, with the planner.
