import { describe, expect, it } from "vitest";

import { rateError, ruleText, upcomingQuarters } from "@/lib/card-terms";

const base = { category: null, merchant: null, cap: null };

describe("card terms helpers", () => {
  it("describes rules in plain words", () => {
    expect(ruleText({ ...base, match_type: "base", multiplier: "1" })).toBe("1x everything else");
    expect(
      ruleText({
        ...base,
        match_type: "category",
        category: { name: "Dining" },
        multiplier: "4",
        cap: { amount_cents: 150000, period: "quarter", rate_after_cap: "1" },
      }),
    ).toBe("4x on Dining, up to $1,500.00 per quarter, then 1x");
    expect(
      ruleText({ ...base, match_type: "merchant", merchant: { name: "Netflix" }, multiplier: "3" }),
    ).toBe("3x at Netflix");
    expect(ruleText({ ...base, match_type: "rotating", multiplier: "5" })).toBe(
      "5x the rotating quarterly categories",
    );
  });

  it("validates rates", () => {
    expect(rateError("3")).toBeNull();
    expect(rateError("1.25")).toBeNull();
    expect(rateError("x")).toBe("Enter a rate like 3 or 1.5");
    expect(rateError("101")).toBe("At most 100x");
  });

  it("lists this quarter and the next seven", () => {
    const q = upcomingQuarters("2026-12-13");
    expect(q[0]).toEqual({ year: 2026, quarter: 4 });
    expect(q[1]).toEqual({ year: 2027, quarter: 1 });
    expect(q).toHaveLength(8);
  });
});
