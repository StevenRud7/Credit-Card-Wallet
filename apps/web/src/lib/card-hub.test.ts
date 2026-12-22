import type { components } from "@rp/api-client";
import { describe, expect, it } from "vitest";

import { activationNeeded, earnLines, hubTabs, rateText, splitByStatus } from "@/lib/card-hub";

type Terms = components["schemas"]["CardTermsResponse"];
type CatalogRule = components["schemas"]["CatalogRuleOut"];
type WalletCard = components["schemas"]["WalletCard"];

function rule(over: Partial<CatalogRule>): CatalogRule {
  return {
    id: Math.random().toString(36).slice(2),
    match_type: "category",
    category: null,
    merchant: null,
    multiplier: "1",
    cap: null,
    valid_from: "2020-01-01",
    valid_to: null,
    notes: null,
    hidden: false,
    apple_pay_only: false,
    ...over,
  };
}

function terms(over: Partial<Terms>): Terms {
  return {
    user_card_id: "c1",
    card_name: "Test Card",
    customized: false,
    catalog_rules: [],
    your_rules: [],
    quarters: [],
    ...over,
  };
}

const today = "2026-12-22";

describe("earnLines", () => {
  it("lists the best rate first and everything else last, skipping hidden and expired rules", () => {
    const t = terms({
      catalog_rules: [
        rule({ match_type: "base", multiplier: "1" }),
        rule({ category: { slug: "dining", name: "Dining" }, multiplier: "3" }),
        rule({ category: { slug: "gas", name: "Gas" }, multiplier: "5", hidden: true }),
        rule({
          category: { slug: "travel", name: "Travel" },
          multiplier: "2",
          valid_to: "2025-12-31",
        }),
        rule({
          category: { slug: "groceries", name: "Groceries" },
          multiplier: "4",
          cap: { amount_cents: 2500000, period: "calendar_year", rate_after_cap: "1" },
        }),
      ],
    });
    const lines = earnLines(t, "points", today);
    expect(lines.map((l) => `${l.rate} ${l.what}`)).toEqual([
      "4x Groceries",
      "3x Dining",
      "1x Everything else",
    ]);
    expect(lines[0]?.detail).toBe("Up to $25,000.00 per calendar year, then 1x");
  });

  it("uses percent for cash back and marks your own rules", () => {
    const t = terms({
      catalog_rules: [rule({ match_type: "base", multiplier: "1.50" })],
      your_rules: [
        {
          id: "y1",
          match_type: "category",
          category: { slug: "dining", name: "Dining" },
          merchant: null,
          multiplier: "3",
          cap: null,
          valid_from: null,
          valid_to: null,
          note: null,
        },
      ],
    });
    const lines = earnLines(t, "cash", today);
    expect(lines.map((l) => [l.rate, l.yours])).toEqual([
      ["3%", true],
      ["1.5%", false],
    ]);
  });

  it("merges merchant rules with the same rate into one line", () => {
    const t = terms({
      catalog_rules: [
        rule({
          match_type: "merchant",
          merchant: { slug: "a", name: "Netflix" },
          multiplier: "3",
        }),
        rule({
          match_type: "merchant",
          merchant: { slug: "b", name: "Hulu" },
          multiplier: "3",
        }),
      ],
    });
    expect(earnLines(t, "points", today).map((l) => l.what)).toEqual(["Netflix, Hulu"]);
  });

  it("drops Apple Pay rates when the card isn't paid with Apple Pay", () => {
    const t = terms({
      catalog_rules: [
        rule({ match_type: "base", multiplier: "1" }),
        rule({ match_type: "base", multiplier: "2", apple_pay_only: true }),
        rule({
          match_type: "merchant",
          merchant: { slug: "u", name: "Uber" },
          multiplier: "3",
          apple_pay_only: true,
        }),
        rule({ match_type: "merchant", merchant: { slug: "a", name: "Apple" }, multiplier: "3" }),
      ],
      card_name: "Apple Card",
    });
    const on = earnLines(t, "cash", today);
    expect(on.map((l) => [l.rate, l.what, l.applePay])).toEqual([
      ["3%", "Apple", false],
      ["3%", "Uber", true],
      ["2%", "Everything else", true],
      ["1%", "Everything else without Apple Pay", false],
    ]);
    const off = earnLines(t, "cash", today, false);
    expect(off.map((l) => [l.rate, l.what])).toEqual([
      ["3%", "Apple"],
      ["1%", "Everything else"],
    ]);
  });
});

describe("card hub helpers", () => {
  it("formats rates without trailing zeros", () => {
    expect(rateText("3.0", "points")).toBe("3x");
    expect(rateText("1.25", "cash")).toBe("1.25%");
    expect(rateText("10", "miles")).toBe("10x");
  });

  it("hides the fee check for closed cards", () => {
    expect(hubTabs("open")).toContain("fee-check");
    expect(hubTabs("closed")).not.toContain("fee-check");
    expect(hubTabs("product_changed")).toEqual(["overview", "credits", "bonus", "terms"]);
  });

  const card = (over: Partial<WalletCard>) =>
    ({ status: "open", rotating: [], ...over }) as WalletCard;
  const q = {
    year: 2026,
    quarter: 4,
    categories: ["Amazon"],
    activated: false,
    activation_deadline: null,
    current: true,
    yours: false,
  };

  it("asks to activate only the current, announced, unactivated quarter", () => {
    expect(activationNeeded(card({ rotating: [q] }))?.quarter).toBe(4);
    expect(activationNeeded(card({ rotating: [{ ...q, activated: true }] }))).toBeNull();
    expect(activationNeeded(card({ rotating: [{ ...q, current: false }] }))).toBeNull();
    expect(activationNeeded(card({ rotating: [q], status: "closed" }))).toBeNull();
  });

  it("splits open and past cards, newest first", () => {
    const cards = [
      card({ id: "a", opened_on: "2024-01-01" }),
      card({ id: "b", opened_on: "2026-01-01" }),
      card({ id: "c", opened_on: "2025-01-01", status: "closed" }),
    ];
    const { open, past } = splitByStatus(cards);
    expect(open.map((c) => c.id)).toEqual(["b", "a"]);
    expect(past.map((c) => c.id)).toEqual(["c"]);
  });
});
