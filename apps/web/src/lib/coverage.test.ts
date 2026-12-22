import { describe, expect, it } from "vitest";

import {
  coverageRows,
  hasSpending,
  listing,
  neverWins,
  overlapGroups,
  visibleRows,
  type CardCategoryValue,
  type Coverage,
  type CoverageCategory,
} from "@/lib/coverage";

const PROGRAM = { slug: "cash", name: "Cash back" };

function value(id: string, rate: string, baseOnly = true): CardCategoryValue {
  return {
    user_card_id: id,
    name: `Card ${id}`,
    program: PROGRAM,
    cents_per_dollar: rate,
    multiplier: rate,
    base_only: baseOnly,
    reasons: baseOnly ? [] : [`${rate}x here`],
  };
}

function row(
  slug: string,
  spend: number,
  cards: CardCategoryValue[],
  extra: Partial<CoverageCategory> = {},
): CoverageCategory {
  return {
    category: { slug, name: `${slug.charAt(0).toUpperCase()}${slug.slice(1)}` },
    spend_cents: spend,
    cards,
    leaders: cards[0] ? [cards[0].user_card_id] : [],
    runner_up_id: cards[1]?.user_card_id ?? null,
    overlap: false,
    gap: false,
    gain_cents_per_dollar: "0",
    gain_cents: 0,
    ...extra,
  };
}

const CARDS = ["a", "b", "c"].map((id, i) => ({
  id,
  name: `Card ${id}`,
  card_slug: `card-${id}`,
  issuer: "Chase",
  network: "Visa",
  color: "#123456",
  annual_fee_cents: i === 2 ? 9500 : 0,
}));

function coverage(categories: CoverageCategory[], redundant: Coverage["redundant"] = []): Coverage {
  return {
    as_of: "2026-12-22",
    period_start: "2025-12-23",
    period_end: "2026-12-22",
    member: { id: "m", name: "Me" },
    overlap_tolerance: "0.05",
    gap_threshold: "1.5",
    cards: CARDS,
    categories,
    top: [],
    overlaps: [],
    gaps: [],
    redundant,
    reasons: [],
    disclaimers: [],
  };
}

const DINING = row("dining", 5000, [value("b", "4", false), value("a", "2"), value("c", "1")], {
  gain_cents_per_dollar: "2",
  gain_cents: 100,
});
const HOME = row("home", 3000, [value("a", "2"), value("b", "2"), value("c", "1")], {
  leaders: ["a", "b"],
  overlap: true,
});
const RENT = row("rent", 0, [value("c", "1"), value("a", "0")], { gap: true });
const OTHER = row("other", 0, [value("a", "2"), value("b", "2")], {
  leaders: ["a", "b"],
  overlap: true,
});

describe("coverageRows", () => {
  const rows = coverageRows(coverage([DINING, HOME, RENT]));

  it("puts one cell per card in column order and marks the best card", () => {
    const dining = rows[0];
    expect(dining?.status).toBe("covered");
    expect(dining?.cells.map((c) => c?.cardId)).toEqual(["a", "b", "c"]);
    expect(dining?.cells.map((c) => c?.best)).toEqual([false, true, false]);
    expect(dining?.best?.user_card_id).toBe("b");
    expect(dining?.runnerUp?.user_card_id).toBe("a");
    expect(dining?.catchAll).toBe(false);
  });

  it("marks tied leaders, not a single best, and a catch-all best card", () => {
    const home = rows[1];
    expect(home?.status).toBe("overlap");
    expect(home?.cells.map((c) => c?.tie)).toEqual([true, true, false]);
    expect(home?.cells.some((c) => c?.best)).toBe(false);
    expect(home?.leaders.map((c) => c.user_card_id)).toEqual(["a", "b"]);
    expect(home?.catchAll).toBe(true);
  });

  it("flags gaps without a winner, and leaves unranked cards empty", () => {
    const rent = rows[2];
    expect(rent?.status).toBe("gap");
    expect(rent?.catchAll).toBe(false);
    expect(rent?.cells.some((c) => c !== null && (c.best || c.tie))).toBe(false);
    expect(rent?.cells[1]).toBeNull();
  });
});

describe("visibleRows", () => {
  const rows = coverageRows(coverage([DINING, HOME, RENT, OTHER]));

  it("shows the categories you spend in until expanded", () => {
    expect(visibleRows(rows, false).rows.map((r) => r.slug)).toEqual(["dining", "home"]);
    expect(visibleRows(rows, false).hidden).toBe(2);
    expect(visibleRows(rows, true)).toEqual({ rows, hidden: 0 });
  });

  it("shows the first rows when there's no spending yet", () => {
    const none = coverageRows(coverage([RENT, OTHER]));
    expect(visibleRows(none, false)).toEqual({ rows: none, hidden: 0 });
    expect(hasSpending(coverage([RENT, OTHER]))).toBe(false);
    expect(hasSpending(coverage([DINING]))).toBe(true);
  });
});

describe("overlapGroups", () => {
  it("groups overlapping categories by the cards that tie, most spending first", () => {
    const bonusTie = row("gas", 9000, [value("c", "3", false), value("b", "3", false)], {
      leaders: ["c", "b"],
      overlap: true,
    });
    const groups = overlapGroups(coverage([bonusTie, HOME, RENT, OTHER]));
    expect(groups).toEqual([
      {
        cardIds: ["b", "c"],
        cardNames: ["Card b", "Card c"],
        categories: ["Gas"],
        spendCents: 9000,
        catchAllOnly: false,
      },
      {
        cardIds: ["a", "b"],
        cardNames: ["Card a", "Card b"],
        categories: ["Home", "Other"],
        spendCents: 3000,
        catchAllOnly: true,
      },
    ]);
  });
});

describe("summary helpers", () => {
  it("lists cards that never win, fee first", () => {
    const data = coverage(
      [],
      [
        { user_card_id: "a", name: "Card a", annual_fee_cents: 0 },
        { user_card_id: "c", name: "Card c", annual_fee_cents: 9500 },
      ],
    );
    expect(neverWins(data).map((c) => c.user_card_id)).toEqual(["c", "a"]);
  });

  it("joins names in plain English", () => {
    expect(listing([])).toBe("");
    expect(listing(["A"])).toBe("A");
    expect(listing(["A", "B"])).toBe("A and B");
    expect(listing(["A", "B", "C"])).toBe("A, B and C");
    expect(listing(["A", "B", "C", "D", "E"])).toBe("A, B, C and 2 more");
  });
});
