# ADR 0005: Issuer application rules are data, evaluated by rule type

- **Status:** Accepted
- **Date:** 2026-12-20

## Context

The next-card planner (brief 4.3, 8.12) has to respect issuer application rules such as Chase 5/24, Amex 1-in-5 and Citi's bonus cooldowns. These rules change, often quietly, and are known with varying confidence. The brief requires them to be "stored as editable data, never hard-coded" (7.5).

## Decision

- **Rules live in `card-data/catalog/issuer-rules.yaml`.** Each has a `rule_type`, typed `params` (validated by `RULE_PARAMS` in `tools/carddata/src/carddata/models.py`), a `scope`, a `confidence`, sources and a review date. They are seeded to `issuer_rules`.
- **One pure evaluator per `rule_type`** in `app/domain/planner/rules.py`, driven only by `params` and `scope`. No issuer name appears in code. The types are:
  - `max_new_accounts_in_window`
  - `application_velocity`
  - `max_open_cards`
  - `bonus_once_per_lifetime`
  - `bonus_cooldown_months`
  - `not_while_holding`
- **What an evaluation returns:** allowed, blocked (naming the rule and the date it clears), or bonus-ineligible. The planner turns that into "why" and "why not now".
- **Uncertain rules never block.** A rule that isn't verified (`needs_review`), a `custom` rule, an unknown type or unreadable params becomes a **caution**.
- **Planner golden scenarios** (`tests/golden/planner_*.yaml`) pin the behaviour with hand-computed expectations.

## Consequences

- A new or changed issuer rule is a data change (YAML, then `carddata validate`, then seed), not a code change, unless it needs a new rule type.
- Wrong or stale rule data degrades to cautions or a wrong date, never a silent hard-coded assumption. Sources and confidence are shown with each rule.
- The planner is greedy month by month. It does not plan ahead around rules: getting one issuer's card now can push another issuer's clear date back. This is documented in PROGRESS.md.
