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

export const loggedBasis: S["SpendingBasisOut"] = {
  source: "transactions",
  logged_days: 365,
  logged_weight_pct: "100",
  full_confidence_days: 90,
  typical_source: null,
};

export const blendedBasis: S["SpendingBasisOut"] = {
  source: "blended",
  logged_days: 20,
  logged_weight_pct: "22",
  full_confidence_days: 90,
  typical_source: "BLS Consumer Expenditure Survey 2025",
};

const cash = { slug: "cash", name: "Cash back" };
const ur = { slug: "ur", name: "Ultimate Rewards" };

function rateCard(
  name: string,
  cents: string,
  program = ur,
  userCardId: string | null = null,
  reasons: string[] = [],
): S["RateCard"] {
  return {
    user_card_id: userCardId,
    name,
    program,
    cents_per_dollar: cents,
    multiplier: program === cash ? cents : String(Number(cents) / 1.25),
    kind: Number(cents) > 1.5 ? "category" : "base",
    reasons,
  };
}

/** Your Blue Cash Everyday (3% groceries, 1% else) against a candidate's rates. */
export function rates(
  name: string,
  candidate: { groceries: string; dining: string; travel: string },
  spend = { groceries: 600000, dining: 120000, travel: 0 },
): S["CategoryRate"][] {
  const bce = (cents: string) => rateCard("Blue Cash Everyday", cents, cash, "uc-bce");
  const row = (
    slug: "groceries" | "dining" | "travel",
    label: string,
    mine: string,
  ): S["CategoryRate"] => {
    const edge = Number(candidate[slug]) - Number(mine);
    return {
      category: { slug, name: label },
      spend_cents: spend[slug],
      candidate: rateCard(
        name,
        candidate[slug],
        ur,
        null,
        slug === "groceries" ? ["Up to $25,000 a year"] : [],
      ),
      your_best: bce(mine),
      edge_cents_per_dollar: String(edge),
      verdict: edge > 0 ? "better" : edge < 0 ? "worse" : "same",
      gain_cents: Math.round((edge * spend[slug]) / 100),
    };
  };
  return [
    row("groceries", "Groceries", "3"),
    row("dining", "Dining", "1"),
    row("travel", "Travel", "1"),
  ];
}

export function fitResult(
  slug: string,
  name: string,
  yearly: number,
  candidate = { groceries: "5", dining: "3", travel: "1" },
  spend?: { groceries: number; dining: number; travel: number },
): S["FitResult"] {
  const r = rates(name, candidate, spend);
  const count = (v: string) => r.filter((x) => x.verdict === v).length;
  return {
    card: {
      slug,
      name,
      issuer: "Chase",
      network: "Visa",
      color: "#1f3a68",
      program: ur,
      last_verified_on: "2026-12-01",
    },
    overlap_pct: "40",
    marginal_rewards_cents: yearly + 9500,
    annual_fee_cents: 9500,
    steady_state_net_cents: yearly,
    benefits_cents: 0,
    signup_bonus_cents: 75000,
    signup_bonus_reachable: true,
    first_year_fee_cents: 9500,
    first_year_extras_cents: 75000,
    first_year_net_cents: yearly + 75000,
    categories: [],
    new_programs: [],
    pooling_unlocks: [],
    reasons: [`${name} earns 3x on dining, where you spend the most.`],
    rates: r,
    rate_overlap: {
      better: count("better"),
      same: count("same"),
      worse: count("worse"),
      overlap_pct: String(Math.round(((count("same") + count("worse")) / r.length) * 100)),
    },
    highlights: r
      .filter((x) => x.verdict === "better")
      .map(
        (x) =>
          `${x.category.name}: ${x.candidate.cents_per_dollar}¢ per $1 vs ${x.your_best?.cents_per_dollar ?? "0"}¢ on your Blue Cash Everyday`,
      ),
  };
}

export function fitResponse(
  results: S["FitResult"][],
  basis: S["SpendingBasisOut"] = loggedBasis,
): S["FitResponse"] {
  return {
    as_of: "2026-12-23",
    period_start: "2025-12-23",
    period_end: "2026-12-23",
    member,
    spending_source: basis.source,
    spending_basis: basis,
    spend_cents: results[0]?.rates.reduce((n, r) => n + r.spend_cents, 0) ?? 0,
    usage_pct: "50",
    results,
    disclaimers: [],
  };
}
