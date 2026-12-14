import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  centsPerDollar,
  overlapSplit,
  profileFromRows,
  sharePct,
  signedUsd,
  toggle,
  useDebouncedValue,
  type CategoryShare,
} from "@/lib/recommendations";

function share(slug: string, spend: number, won: number): CategoryShare {
  return {
    category: { slug, name: slug },
    spend_cents: spend,
    won_cents: won,
    before_cents: 0,
    after_cents: 0,
    gain_cents: 0,
    best_before: null,
  };
}

describe("recommendation helpers", () => {
  it("formats signed yearly changes", () => {
    expect(signedUsd(1250)).toBe("+$12.50");
    expect(signedUsd(-350)).toBe("-$3.50");
    expect(signedUsd(0)).toBe("$0.00");
  });

  it("computes value per dollar and shares", () => {
    expect(centsPerDollar(375, 10_000)).toBe("3.8¢");
    expect(centsPerDollar(10, 0)).toBeNull();
    expect(sharePct(1, 3)).toBe(33);
    expect(sharePct(5, 0)).toBe(0);
  });

  it("splits a fit into new and overlapping categories", () => {
    const split = overlapSplit([
      share("dining", 100_000, 100_000),
      share("groceries", 50_000, 0),
      share("travel", 20_000, 5_000),
      share("refunds-only", 0, 0),
    ]);
    expect(split.totalCents).toBe(170_000);
    expect(split.wonCents).toBe(105_000);
    expect(split.keptCents).toBe(65_000);
    expect(split.newCategories.map((c) => c.category.slug)).toEqual(["dining", "travel"]);
    expect(split.coveredCategories.map((c) => c.category.slug)).toEqual(["groceries"]);
  });

  it("builds a spending profile from rows", () => {
    expect(
      profileFromRows([
        { category: "dining", dollars: "$1,200" },
        { category: "groceries", dollars: "" },
        { category: "", dollars: "5" },
      ]),
    ).toEqual({ profile: { dining: 120_000 } });
    expect(profileFromRows([{ category: "dining", dollars: "abc" }])).toEqual({
      error: '"abc" isn\'t a dollar amount.',
    });
    expect(
      profileFromRows([
        { category: "dining", dollars: "1" },
        { category: "dining", dollars: "2" },
      ]),
    ).toEqual({ error: "Each category can only appear once." });
    expect(profileFromRows([])).toEqual({ error: "Add yearly spending for a category." });
  });

  it("toggles list members in order", () => {
    expect(toggle(["a", "b"], "c")).toEqual(["a", "b", "c"]);
    expect(toggle(["a", "b", "c"], "b")).toEqual(["a", "c"]);
  });
});

describe("useDebouncedValue", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("settles only after the value stops changing", () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ v }) => useDebouncedValue(v, 300), {
      initialProps: { v: 1 },
    });
    rerender({ v: 2 });
    act(() => {
      vi.advanceTimersByTime(200);
    });
    rerender({ v: 3 });
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(result.current).toBe(1);
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(result.current).toBe(3);
  });
});
