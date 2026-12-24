import { describe, expect, it } from "vitest";

import { headToHead, type CategoryRate, type FitResult, type RateCard } from "./compare";
import {
  canUseOnlyLogged,
  compareTwoHref,
  earnsMoreLines,
  filterRates,
  fitVerdict,
  parseVs,
  rateLine,
  rateNotes,
  rateOverlapText,
  spendingOverlapText,
  spendingWinPct,
  typicalSourceText,
  winnerName,
  winsText,
} from "./compare-view";

function rc(cents: string, name = "Candidate", reasons: string[] = []): RateCard {
  return {
    user_card_id: name === "Candidate" ? null : "uc1",
    name,
    program: { slug: "cash", name: "Cash" },
    cents_per_dollar: cents,
    multiplier: cents,
    kind: "category",
    reasons,
  };
}

function rate(slug: string, cand: string, mine: string | null, spend = 0, gain = 0): CategoryRate {
  const edge = Number(cand) - (mine === null ? 0 : Number(mine));
  return {
    category: { slug, name: (slug[0] ?? "").toUpperCase() + slug.slice(1) },
    spend_cents: spend,
    candidate: rc(cand),
    your_best: mine === null ? null : rc(mine, "Citi Double Cash"),
    edge_cents_per_dollar: String(edge),
    verdict: edge > 0.05 ? "better" : edge < -0.05 ? "worse" : "same",
    gain_cents: gain,
  };
}

function result(
  rates: CategoryRate[],
  opts: {
    net?: number;
    first?: number;
    fee?: number;
    won?: number;
    spend?: number;
    highlights?: string[];
    name?: string;
  } = {},
): FitResult {
  const better = rates.filter((r) => r.verdict === "better").length;
  const same = rates.filter((r) => r.verdict === "same").length;
  const spend = opts.spend ?? 0;
  return {
    card: {
      slug: (opts.name ?? "card").toLowerCase(),
      name: opts.name ?? "Card",
      issuer: "Bank",
      network: "Visa",
      color: "#000000",
      program: { slug: "cash", name: "Cash" },
      last_verified_on: null,
    },
    overlap_pct: "0",
    marginal_rewards_cents: 0,
    annual_fee_cents: opts.fee ?? 0,
    steady_state_net_cents: opts.net ?? 0,
    benefits_cents: 0,
    signup_bonus_cents: 0,
    signup_bonus_reachable: null,
    first_year_fee_cents: 0,
    first_year_extras_cents: 0,
    first_year_net_cents: opts.first ?? 0,
    categories:
      spend > 0
        ? [
            {
              category: { slug: "groceries", name: "Groceries" },
              spend_cents: spend,
              won_cents: opts.won ?? 0,
              before_cents: 0,
              after_cents: 0,
              gain_cents: 0,
              best_before: null,
            },
          ]
        : [],
    new_programs: [],
    pooling_unlocks: [],
    reasons: [],
    rates,
    rate_overlap: { better, same, worse: rates.length - better - same, overlap_pct: "0" },
    highlights: opts.highlights ?? [],
  };
}

const rates = [
  rate("groceries", "6", "1.5", 600000, 27000),
  rate("dining", "1", "3", 200000, 0),
  rate("gas", "3", "1.5", 0, 0),
  rate("travel", "1.5", "1.5", 100000, 0),
];

describe("fitVerdict", () => {
  it("says worth adding when it pays for itself, even at 5% vs 1.5% on heavy spending", () => {
    const v = fitVerdict(result(rates, { net: 14500, first: 34500, fee: 9500 }));
    expect(v.tone).toBe("good");
    expect(v.title).toBe("Worth adding: +$145.00 a year after the fee");
    expect(v.detail).toContain("2 of 4 categories");
  });

  it("calls out first-year-only value", () => {
    const v = fitVerdict(result(rates, { net: -2000, first: 20000, fee: 9500 }));
    expect(v.tone).toBe("mixed");
    expect(v.title).toBe("Good for the first year: +$200.00, then -$20.00 a year");
  });

  it("says it mostly overlaps when your cards match it everywhere", () => {
    const v = fitVerdict(result([rate("dining", "1", "3")], { net: 0 }));
    expect(v.title).toBe("Mostly overlaps your cards");
    expect(v.detail).toContain("already match or beat");
  });

  it("says it costs more when it wins real spending but the fee is higher", () => {
    const v = fitVerdict(result(rates, { net: -4000, fee: 25000, won: 5000, spend: 10000 }));
    expect(v.title).toBe("Costs more than it adds: -$40.00 a year after the fee");
  });
});

describe("earns-more lines", () => {
  it("uses the API highlights when present", () => {
    expect(earnsMoreLines(result(rates, { highlights: ["A", "B", "C"] }), 2)).toEqual(["A", "B"]);
  });

  it("falls back to rate lines naming your card, biggest edge first", () => {
    expect(earnsMoreLines(result(rates))).toEqual([
      "Groceries: 6¢ per $1 vs 1.5¢ on your Citi Double Cash",
      "Gas: 3¢ per $1 vs 1.5¢ on your Citi Double Cash",
    ]);
    expect(rateLine(rate("gas", "2", null))).toBe(
      "Gas: 2¢ per $1 vs none of your cards earns anything there",
    );
  });
});

describe("overlap text", () => {
  it("counts categories your cards already match or beat", () => {
    expect(rateOverlapText(result(rates))).toBe(
      "Your cards already match or beat it in 2 of 4 categories.",
    );
    expect(rateOverlapText(result([rate("dining", "1", "3")]))).toBe(
      "Your cards already match or beat it in every category.",
    );
    expect(rateOverlapText(result([]))).toBe("No categories to compare.");
  });

  it("describes the spending it wins, or says there is none", () => {
    expect(spendingWinPct(result(rates))).toBeNull();
    expect(spendingOverlapText(result(rates), "transactions")).toBe("No spending to compare yet.");
    const r = result(rates, { spend: 300000, won: 120000 });
    expect(spendingWinPct(r)).toBe(40);
    expect(spendingOverlapText(r, "transactions")).toBe(
      "It beats your best card on 40% of your spending ($1,200.00 of $3,000.00).",
    );
    expect(spendingOverlapText(r, "typical")).toContain("of typical spending");
    expect(spendingOverlapText(result(rates, { spend: 100 }), "profile")).toBe(
      "Your cards already do as well or better on all of the budget you entered.",
    );
  });
});

describe("filterRates", () => {
  it("defaults to what's better plus your top spending", () => {
    expect(filterRates(rates, "focus", 1).map((r) => r.category.slug)).toEqual([
      "groceries",
      "gas",
    ]);
    expect(filterRates(rates, "focus").map((r) => r.category.slug)).toEqual([
      "groceries",
      "dining",
      "gas",
      "travel",
    ]);
  });

  it("filters by verdict or shows all", () => {
    expect(filterRates(rates, "worse").map((r) => r.category.slug)).toEqual(["dining"]);
    expect(filterRates(rates, "same").map((r) => r.category.slug)).toEqual(["travel"]);
    expect(filterRates(rates, "all")).toHaveLength(4);
  });

  it("falls back to the first rows when nothing is better and nothing is spent", () => {
    const flat = Array.from({ length: 8 }, (_, i) => rate(`c${String(i)}`, "1", "2"));
    expect(filterRates(flat, "focus")).toHaveLength(6);
  });

  it("joins the fine print", () => {
    expect(rateNotes(rc("5", "X", ["up to $1,500 a quarter", "rotating"]))).toBe(
      "up to $1,500 a quarter · rotating",
    );
  });
});

describe("two cards", () => {
  const a = result([rate("groceries", "6", "1.5"), rate("dining", "1", "3")], { name: "A" });
  const b = result([rate("groceries", "3", "1.5"), rate("dining", "1", "3")], { name: "B" });
  const h = headToHead(a, b);

  it("names each row's winner", () => {
    expect(h.rows[0] && winnerName(h.rows[0], "A", "B")).toBe("A");
    expect(h.rows[1] && winnerName(h.rows[1], "A", "B")).toBe("Your Citi Double Cash");
  });

  it("summarizes the win counts", () => {
    expect(winsText(h, "A", "B")).toBe(
      "A earns more in 1 category, B in 0, your cards match or beat both in 1.",
    );
  });

  it("builds and reads the two-card link", () => {
    expect(compareTwoHref("a", "b")).toBe("/next?tab=compare&card=a&vs=b");
    expect(compareTwoHref("a")).toBe("/next?tab=compare&card=a&vs=");
    expect(parseVs(new URLSearchParams("vs=b"))).toBe("b");
    expect(parseVs(new URLSearchParams("vs="))).toBe("");
    expect(parseVs(new URLSearchParams("card=a"))).toBeNull();
  });
});

describe("spending basis", () => {
  const basis = {
    source: "blended" as const,
    logged_days: 10,
    logged_weight_pct: "11",
    full_confidence_days: 90,
    typical_source: "U.S. BLS Consumer Expenditure Surveys, 2025",
  };

  it("offers only-my-spending while typical spending fills in", () => {
    expect(canUseOnlyLogged(basis, "auto")).toBe(true);
    expect(canUseOnlyLogged({ ...basis, source: "transactions" }, "auto")).toBe(false);
    expect(canUseOnlyLogged({ ...basis, source: "transactions" }, "logged")).toBe(true);
  });

  it("credits the BLS for typical spending", () => {
    expect(typicalSourceText(basis)).toContain("U.S. Bureau of Labor Statistics");
    expect(typicalSourceText({ ...basis, source: "profile" })).toBeNull();
  });
});
