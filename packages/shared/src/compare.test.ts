import { describe, expect, it } from "vitest";

import {
  basisText,
  cpd,
  gainBars,
  hasSpendingGains,
  headToHead,
  rateGroups,
  rateOverlapPct,
  rateSummary,
  signedCpd,
  type CategoryRate,
  type FitResult,
  type RateCard,
  type SpendingBasis,
} from "./compare";

function rc(cents: string, name = "Candidate", id: string | null = null): RateCard {
  return {
    user_card_id: id,
    name,
    program: { slug: "cash", name: "Cash" },
    cents_per_dollar: cents,
    multiplier: cents,
    kind: "category",
    reasons: [],
  };
}

function rate(
  slug: string,
  cand: string,
  mine: string | null,
  opts: { spend?: number; gain?: number } = {},
): CategoryRate {
  const edge = Number(cand) - (mine === null ? 0 : Number(mine));
  return {
    category: { slug, name: (slug[0] ?? "").toUpperCase() + slug.slice(1) },
    spend_cents: opts.spend ?? 0,
    candidate: rc(cand),
    your_best: mine === null ? null : rc(mine, "Flat 2%", "uc1"),
    edge_cents_per_dollar: String(edge),
    verdict: edge > 0.05 ? "better" : edge < -0.05 ? "worse" : "same",
    gain_cents: opts.gain ?? 0,
  };
}

function result(name: string, rates: CategoryRate[], net = 0, firstYear = 0): FitResult {
  const better = rates.filter((r) => r.verdict === "better").length;
  const same = rates.filter((r) => r.verdict === "same").length;
  return {
    card: {
      slug: name.toLowerCase(),
      name,
      issuer: "Bank",
      network: "Visa",
      color: "#000000",
      program: { slug: "cash", name: "Cash" },
      last_verified_on: null,
    },
    overlap_pct: "50",
    marginal_rewards_cents: 0,
    annual_fee_cents: 0,
    steady_state_net_cents: net,
    benefits_cents: 0,
    signup_bonus_cents: 0,
    signup_bonus_reachable: null,
    first_year_fee_cents: 0,
    first_year_extras_cents: 0,
    first_year_net_cents: firstYear,
    categories: [],
    new_programs: [],
    pooling_unlocks: [],
    reasons: [],
    rates,
    rate_overlap: {
      better,
      same,
      worse: rates.length - better - same,
      overlap_pct: rates.length ? String(((rates.length - better) * 100) / rates.length) : "100",
    },
    highlights: [],
  };
}

describe("rate text", () => {
  it("formats rates and differences per $1", () => {
    expect(cpd("6")).toBe("6¢");
    expect(signedCpd("2.5")).toBe("+2.5¢");
    expect(signedCpd("-0.5")).toBe("-0.5¢");
    expect(signedCpd("0")).toBe("0¢");
  });
});

describe("rate groups and summary", () => {
  const r = result("Grocer", [
    rate("groceries", "6", "2", { spend: 300000, gain: 12000 }),
    rate("gas", "2", "2"),
    rate("dining", "1", "3"),
  ]);

  it("splits by verdict and keeps the API order", () => {
    const groups = rateGroups(r.rates);
    expect(groups.better.map((x) => x.category.slug)).toEqual(["groceries"]);
    expect(groups.same.map((x) => x.category.slug)).toEqual(["gas"]);
    expect(groups.worse.map((x) => x.category.slug)).toEqual(["dining"]);
  });

  it("summarizes the general overlap", () => {
    expect(rateSummary(r)).toBe("Earns more than your cards in 1 of 3 categories.");
    expect(rateOverlapPct(r)).toBe(67);
    expect(rateSummary(result("Same", [rate("gas", "2", "2")]))).toBe(
      "Your cards already match or beat it in every category.",
    );
  });
});

describe("gainBars", () => {
  it("uses yearly dollars on your spending, biggest change first", () => {
    const r = result("Grocer", [
      rate("groceries", "6", "2", { spend: 300000, gain: 12000 }),
      rate("dining", "1", "3", { spend: 100000, gain: -20000 }),
      rate("gas", "4", "2"),
    ]);
    expect(hasSpendingGains(r)).toBe(true);
    const bars = gainBars(r, "spending");
    expect(bars.map((b) => [b.slug, b.value, b.label])).toEqual([
      ["dining", -200, "-$200.00 a year"],
      ["groceries", 120, "+$120.00 a year"],
    ]);
    expect(bars[1]?.detail).toBe("6¢ vs 2¢ on your Flat 2%");
  });

  it("shows rate edges with no spending, and falls back to them", () => {
    const r = result("Grocer", [
      rate("groceries", "6", "2"),
      rate("gas", "2", "2"),
      rate("dining", "1", null),
    ]);
    expect(hasSpendingGains(r)).toBe(false);
    const bars = gainBars(r, "spending");
    expect(bars.map((b) => [b.slug, b.label])).toEqual([
      ["groceries", "+4¢ per $1"],
      ["dining", "+1¢ per $1"],
    ]);
    expect(bars[1]?.detail).toBe("1¢ (no card yet)");
    expect(gainBars(r, "rate")).toEqual(bars);
  });
});

describe("basisText", () => {
  const basis = (source: SpendingBasis["source"], days = 0): SpendingBasis => ({
    source,
    logged_days: days,
    logged_weight_pct: "0",
    full_confidence_days: 90,
    typical_source: null,
  });
  it("says which spending the values use", () => {
    expect(basisText(basis("transactions", 200))).toBe("Based on your last 12 months of spending.");
    expect(basisText(basis("profile"))).toBe("Based on the yearly amounts you entered.");
    expect(basisText(basis("typical"))).toContain("typical U.S. household spending");
    expect(basisText(basis("blended", 1))).toBe(
      "Based on 1 day of your spending plus typical U.S. household spending, until you've logged 90 days.",
    );
  });
});

describe("headToHead", () => {
  it("lines up two cards per category against your best", () => {
    const a = result(
      "Grocer",
      [
        rate("groceries", "6", "2", { gain: 12000 }),
        rate("dining", "1", "3"),
        rate("gas", "2", "1"),
      ],
      5000,
      20000,
    );
    const b = result(
      "Diner",
      [
        rate("groceries", "1", "2"),
        rate("dining", "4", "3", { gain: 3000 }),
        rate("gas", "2", "1"),
      ],
      1000,
      25000,
    );
    const h = headToHead(a, b);
    expect(h.rows.map((r) => [r.slug, r.winner])).toEqual([
      ["groceries", "a"],
      ["dining", "b"],
      ["gas", "tie"],
    ]);
    expect([h.aWins, h.bWins, h.ties, h.yoursWins]).toEqual([1, 1, 1, 0]);
    expect(h.rows[0]?.yourBest?.name).toBe("Flat 2%");
    expect([h.rows[0]?.gainACents, h.rows[1]?.gainBCents]).toEqual([12000, 3000]);
    expect(h.netDiffCents).toBe(4000);
    expect(h.firstYearDiffCents).toBe(-5000);
    expect(h.verdict).toBe(
      "Grocer adds $40.00 a year more than Diner for your spending, after fees.",
    );
  });

  it("says when your card matches or beats both, and when they're even", () => {
    const a = result("A", [rate("dining", "1", "3")]);
    const b = result("B", [rate("dining", "2", "3")]);
    const h = headToHead(a, b);
    expect(h.rows[0]?.winner).toBe("yours");
    expect(h.yoursWins).toBe(1);
    // A tie with your card goes to yours too: adding either card gains nothing there.
    const tied = headToHead(
      result("A", [rate("insurance", "2", "2")]),
      result("B", [rate("insurance", "1", "2")]),
    );
    expect(tied.rows[0]?.winner).toBe("yours");
    expect(h.verdict).toBe("A and B add the same yearly value for your spending, after fees.");
  });

  it("refuses results from different requests", () => {
    expect(() => headToHead(result("A", [rate("gas", "1", null)]), result("B", []))).toThrow(
      "gas is missing",
    );
  });
});
