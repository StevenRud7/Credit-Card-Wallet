import { headToHead } from "@rp/shared/compare";

import {
  differingRows,
  earnText,
  filteredRates,
  parseSlugs,
  spendingOverlap,
  verdictFor,
  winsText,
} from "@/features/plan/compare-logic";
import { topDifferences } from "@/features/plan/compared-with-yours";
import { blendedBasis, fitResult, loggedBasis } from "@/features/plan/fixtures";

describe("compare logic", () => {
  it("parses ?card= slugs without blanks or repeats", () => {
    expect(parseSlugs(" a, b,,a ,c", 2)).toEqual(["a", "b"]);
    expect(parseSlugs(undefined, 5)).toEqual([]);
    expect(parseSlugs(["a", "b"], 5)).toEqual(["a", "b"]);
  });

  it("states the earn rate as the issuer does", () => {
    const [groceries] = fitResult("x", "X", 0).rates;
    if (!groceries?.your_best) throw new Error("fixture");
    expect(earnText(groceries.candidate)).toBe("4x Ultimate Rewards");
    expect(earnText(groceries.your_best)).toBe("3% cash back");
  });

  it("adds your top spending to the 'Earns more' filter", () => {
    const result = fitResult("x", "X", 0, { groceries: "1", dining: "3", travel: "1" });
    const better = filteredRates(result.rates, "better");
    expect(better.main.map((r) => r.category.slug)).toEqual(["dining"]);
    // Groceries is where you spend the most, though this card earns less there.
    expect(better.topSpending.map((r) => r.category.slug)).toEqual(["groceries"]);
    expect(filteredRates(result.rates, "worse").topSpending).toEqual([]);
    expect(filteredRates(result.rates, "all").main).toHaveLength(3);
  });

  it("never shows 100% spending overlap with no spending", () => {
    const none = fitResult("x", "X", 0, undefined, { groceries: 0, dining: 0, travel: 0 });
    expect(spendingOverlap(none, loggedBasis).pct).toBeNull();
    const some = fitResult("x", "X", 0);
    expect(spendingOverlap(some, loggedBasis)).toEqual({
      pct: 40,
      text: "40% overlap. Beats your best card on 60% of your spending.",
    });
    expect(spendingOverlap(some, { ...blendedBasis, source: "typical" }).text).toMatch(
      /typical U\.S\. household spending\.$/,
    );
  });

  it("a big rate edge on heavy spending can still make a fee card worth it", () => {
    // 5¢ vs your 3¢ on $6,000 of groceries covers the fee: +$42 a year.
    expect(verdictFor(fitResult("x", "X", 4200)).badge).toBe("Adds value");
    expect(verdictFor(fitResult("x", "X", -2000)).badge).toBe("First year only");
  });

  it("lines up two cards and counts wins", () => {
    const h = headToHead(
      fitResult("a", "A", 100),
      fitResult("b", "B", 0, { groceries: "5", dining: "5", travel: "0.5" }),
    );
    expect(winsText(h, "A", "B")).toBe(
      "A earns more in 0 categories, B in 1 category, they tie in 1 category, your cards match or beat both in 1 category.",
    );
    expect(differingRows(h.rows).map((r) => r.slug)).toEqual(["dining", "travel"]);
  });

  it("picks the biggest edges, then the biggest shortfall, for the card detail", () => {
    const result = fitResult("x", "X", 0, { groceries: "2", dining: "4", travel: "1.5" });
    expect(topDifferences(result.rates).map((r) => r.category.slug)).toEqual([
      "dining",
      "travel",
      "groceries",
    ]);
  });
});
