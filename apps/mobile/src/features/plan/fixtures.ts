/** Test fixtures for the Plan screens (shapes from the generated API types). */
import type { components } from "@rp/api-client";

type S = components["schemas"];

export const member: S["MemberRef"] = { id: "m1", name: "Alex" };

const csp: S["CardSummary"] = {
  slug: "chase-sapphire-preferred",
  name: "Sapphire Preferred",
  issuer: "Chase",
  color: "#1f3a68",
  annual_fee_cents: 9500,
  last_verified_on: "2026-12-01",
};

const gold: S["CardSummary"] = {
  slug: "amex-gold",
  name: "Gold Card",
  issuer: "American Express",
  color: "#c9a45c",
  annual_fee_cents: 32500,
  last_verified_on: "2026-11-20",
};

export const profile: S["PlannerProfile"] = {
  member,
  score_range: "740-799",
  loan_type: "mortgage",
  loan_date: "2027-09-01",
  pause_months: 6,
  max_new_per_year: 4,
  spacing_days: 90,
  saved: true,
};

export const plan: S["PlanResponse"] = {
  member,
  as_of: "2026-12-23",
  months: [
    {
      month: "2027-01-01",
      status: "pick",
      opens_on: "2027-01-01",
      pick: {
        card: csp,
        apply_on: "2027-01-05",
        value_cents: 85000,
        marginal_rewards_cents: 21000,
        annual_fee_cents: 9500,
        first_year_fee_cents: 9500,
        benefits_cents: 5000,
        bonus_cents: 75000,
        bonus_reachable: true,
        why: ["Earns 3x on your $6,000 a year of dining."],
        cautions: ["Counts toward Chase's 5/24."],
      },
      notes: [],
      candidates: [],
    },
    {
      month: "2027-02-01",
      status: "spacing",
      opens_on: "2027-04-05",
      pick: null,
      notes: [],
      candidates: [],
    },
    {
      month: "2027-03-01",
      status: "loan_pause",
      opens_on: "2027-09-02",
      pick: null,
      notes: [],
      candidates: [],
    },
  ],
  candidates: [
    {
      card: gold,
      status: "blocked",
      clears_on: "2027-06-01",
      bonus_clears_on: null,
      value_cents: 40000,
      bonus_reachable: true,
      planned_on: null,
      why_not_now: ["You opened an Amex card in the last 90 days."],
      cautions: [],
      blocks: [],
      bonus_blocks: [],
    },
  ],
  pause_starts_on: "2027-03-01",
  pause_ends_on: "2027-09-01",
  yearly_spend_cents: 2400000,
  spending_basis: {
    source: "transactions",
    logged_days: 365,
    logged_weight_pct: "100",
    full_confidence_days: 90,
    typical_source: null,
  },
  new_cards_24: 3,
  profile,
  notes: [],
  disclaimers: ["Plans use the terms on file."],
};

export const household: S["HouseholdResponse"] = {
  members: [
    {
      id: "m1",
      name: "Alex",
      is_primary: true,
      open_cards: 4,
      total_cards: 5,
      new_cards_24: 3,
      next_drop_on: "2027-02-14",
      pooling: [],
    },
    {
      id: "m2",
      name: "Sam",
      is_primary: false,
      open_cards: 6,
      total_cards: 6,
      new_cards_24: 5,
      next_drop_on: null,
      pooling: [],
    },
  ],
};

export function catalogCard(slug: string, name: string, issuer: string) {
  return {
    slug,
    name,
    issuer,
    network: "Visa",
    color: "#334155",
    annual_fee_cents: 9500,
    status: "available",
    last_verified_on: "2026-12-01",
    program: { slug: "points", name: "Points", kind: "points", default_cpp: "1.25" },
    earn: [],
  };
}

export const categories = [
  { slug: "dining", name: "Dining", parent: null, description: null },
  { slug: "groceries", name: "Groceries", parent: null, description: null },
];

export const totals = (rewards: number, fees: number) => ({
  rewards_cents: rewards,
  fees_cents: fees,
  benefits_cents: 0,
  net_cents: rewards - fees,
  net_with_benefits_cents: rewards - fees,
});
