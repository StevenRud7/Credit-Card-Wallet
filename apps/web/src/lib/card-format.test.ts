import { describe, expect, it } from "vitest";

import { bonusText, feeText, rotatingText, yearlyCreditCents } from "@/lib/card-format";

const credit = (
  frequency: "monthly" | "quarterly" | "semiannual" | "annual" | "every_n_years",
  amount_cents: number,
) => ({
  name: frequency,
  amount_cents,
  frequency,
  every_n_years: frequency === "every_n_years" ? 4 : null,
  enrollment_required: false,
});

describe("card text helpers", () => {
  it("totals a year of recurring credits, skipping multi-year ones", () => {
    const credits = [
      credit("monthly", 1000),
      credit("quarterly", 7500),
      credit("semiannual", 30000),
      credit("annual", 20000),
      credit("every_n_years", 12000),
    ];
    expect(yearlyCreditCents(credits)).toBe(12_000 + 30_000 + 60_000 + 20_000);
  });

  it("describes welcome offers, fees and rotating quarters", () => {
    const base = { min_spend_cents: 400000, window_days: 90, eligibility_notes: null };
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
});
