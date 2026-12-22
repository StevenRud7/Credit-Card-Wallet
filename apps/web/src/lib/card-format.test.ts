import type { EarnSummary } from "@rp/api-client";
import { describe, expect, it } from "vitest";

import {
  baseEarn,
  bonusHeadline,
  bonusText,
  matchText,
  orderedEarnLines,
  topEarnLine,
  capText,
  creditText,
  feeText,
  rotatingText,
  yearlyCreditCents,
} from "@/lib/card-format";

const credit = (
  frequency: "monthly" | "quarterly" | "semiannual" | "annual" | "every_n_years",
  amount_cents: number,
  unlock_spend_cents: number | null = null,
) => ({
  name: frequency,
  amount_cents,
  frequency,
  every_n_years: frequency === "every_n_years" ? 4 : null,
  enrollment_required: false,
  unlock_spend_cents,
});

describe("card text helpers", () => {
  it("totals a year of recurring credits, skipping multi-year and spend-unlocked ones", () => {
    const credits = [
      credit("monthly", 1000),
      credit("quarterly", 7500),
      credit("semiannual", 30000),
      credit("annual", 20000),
      credit("every_n_years", 12000),
      credit("annual", 10000, 1_000_000),
    ];
    expect(yearlyCreditCents(credits)).toBe(12_000 + 30_000 + 60_000 + 20_000);
    expect(creditText(credit("annual", 10000, 1_000_000))).toBe(
      "$100.00 each year after $10,000.00 in purchases in a calendar year",
    );
  });

  it("describes welcome offers, fees and rotating quarters", () => {
    const base = {
      min_spend_cents: 400000,
      window_days: 90,
      eligibility_notes: null,
      match_multiplier: null,
      match_days: null,
    };
    expect(bonusText({ ...base, reward_points: 60000, reward_cents: null })).toBe(
      "60,000 points after $4,000.00 in 90 days",
    );
    expect(bonusText({ ...base, reward_points: null, reward_cents: 20000 })).toBe(
      "$200.00 after $4,000.00 in 90 days",
    );
    expect(feeText(0)).toBe("$0");
    expect(feeText(null)).toBe("Unknown");
    expect(
      rotatingText({
        year: 2027,
        quarter: 1,
        categories: ["Groceries"],
        merchants: ["American Red Cross"],
        activation_start: null,
        activation_deadline: "2027-03-14",
      }),
    ).toBe("Q1 2027: Groceries, American Red Cross (activate by Mar 14, 2027)");
  });

  it("describes caps, including a promo's total (lifetime) limit", () => {
    const earn = {
      multiplier: "10",
      match_type: "merchant" as const,
      category: null,
      merchant: "Peloton",
      cap_cents: 500000,
      cap_period: "lifetime" as const,
      rate_after_cap: "1",
      requires_activation: false,
      apple_pay_only: false,
      notes: null,
    };
    expect(capText(earn, "points")).toBe("on up to $5,000.00 in total, then 1x");
    expect(capText({ ...earn, cap_period: "quarter" }, "points")).toBe(
      "on up to $5,000.00 per quarter, then 1x",
    );
  });
});

describe("Apple Pay rates and rewards matches", () => {
  const earn = (over: Partial<EarnSummary>): EarnSummary => ({
    multiplier: "3",
    match_type: "merchant",
    category: null,
    merchant: null,
    cap_cents: null,
    cap_period: null,
    rate_after_cap: null,
    requires_activation: false,
    apple_pay_only: false,
    notes: null,
    ...over,
  });

  it("heads the earn tiles with the merchant the card is named after", () => {
    const rules = [
      earn({ match_type: "base", multiplier: "1" }),
      earn({ match_type: "base", multiplier: "2", apple_pay_only: true }),
      earn({ merchant: "Ace Hardware", apple_pay_only: true }),
      earn({ merchant: "Uber", apple_pay_only: true }),
      earn({ merchant: "Apple" }),
    ];
    expect(topEarnLine(rules, "Apple Card")?.label).toBe("Apple and 2 more merchants");
    expect(baseEarn(rules)?.multiplier).toBe("2");
    expect(orderedEarnLines(rules, "Apple Card").map((l) => [l.label, l.earn.multiplier])).toEqual([
      ["Apple", "3"],
      ["Ace Hardware, Uber", "3"],
      ["Everything else", "2"],
      ["Everything else", "1"],
    ]);
    expect(topEarnLine([earn({ match_type: "base" })], "X")).toBeNull();
  });

  it("puts a category before a merchant at the same rate", () => {
    const rules = [
      earn({ merchant: "Netflix" }),
      earn({ match_type: "category", category: "Dining" }),
    ];
    expect(topEarnLine(rules, "Some Card")?.label).toBe("Dining");
  });

  it("describes a rewards match, alone or after a fixed bonus", () => {
    const base = {
      min_spend_cents: 50000,
      window_days: 90,
      eligibility_notes: null,
      match_multiplier: "1",
      match_days: 365,
    };
    const only = { ...base, min_spend_cents: 0, reward_points: null, reward_cents: null };
    expect(matchText(only)).toBe(
      "Everything you earn in the first 365 days, matched dollar for dollar",
    );
    expect(bonusHeadline(only)).toBe("Rewards match");
    expect(bonusText(only)).toBe(
      "Everything you earn in the first 365 days, matched dollar for dollar",
    );
    const both = { ...base, reward_points: null, reward_cents: 20000 };
    expect(bonusHeadline(both)).toBe("$200.00");
    expect(bonusText(both)).toBe(
      "$200.00 after $500.00 in 90 days, plus a rewards match: everything you earn in the first 365 days, matched dollar for dollar",
    );
    expect(matchText({ ...both, match_multiplier: null, match_days: null })).toBeNull();
  });
});
