import type { CatalogCard, EarnSummary } from "@rp/api-client";
import { describe, expect, it } from "vitest";

import {
  categoryCentsPerDollar,
  compareHref,
  findCardHref,
  nextHref,
  parseNextQuery,
  searchCards,
  suggestForCategory,
} from "./next-card";

function earn(
  multiplier: string,
  match_type: EarnSummary["match_type"],
  category: string | null = null,
): EarnSummary {
  return {
    multiplier,
    match_type,
    category,
    merchant: null,
    cap_cents: null,
    cap_period: null,
    rate_after_cap: null,
    requires_activation: false,
    apple_pay_only: false,
    notes: null,
  };
}

function card(
  slug: string,
  earnRules: EarnSummary[],
  {
    cpp = "1",
    fee = 0,
    issuer = "Chase",
    status = "available",
  }: { cpp?: string; fee?: number; issuer?: string; status?: CatalogCard["status"] } = {},
): CatalogCard {
  return {
    slug,
    name: `Card ${slug}`,
    issuer,
    issuer_slug: issuer.toLowerCase(),
    network: "Visa",
    network_slug: "visa",
    program: { slug: "p", name: "P", kind: cpp === "1" ? "cash" : "points", default_cpp: cpp },
    color: "#123456",
    status,
    public_url: null,
    last_verified_on: "2026-12-01",
    annual_fee_cents: fee,
    first_year_fee_cents: null,
    fx_fee_bps: null,
    earn: earnRules,
    credits: [],
    signup_bonus: null,
    rotating: null,
  };
}

const query = (qs: string) => new URLSearchParams(qs);

describe("parseNextQuery", () => {
  it("defaults to Recommended", () => {
    expect(parseNextQuery(query(""))).toEqual({ tab: "recommended", card: "", category: "" });
  });

  it("reads a known tab and ignores an unknown one", () => {
    expect(parseNextQuery(query("tab=browse")).tab).toBe("browse");
    expect(parseNextQuery(query("tab=nope")).tab).toBe("recommended");
  });

  it("opens Compare for a card or a category without a tab", () => {
    expect(parseNextQuery(query("card=x"))).toEqual({ tab: "compare", card: "x", category: "" });
    expect(parseNextQuery(query("category=dining")).tab).toBe("compare");
    expect(parseNextQuery(query("tab=what-if&card=x")).tab).toBe("what-if");
  });
});

describe("links", () => {
  it("builds Next card links with a clean default", () => {
    expect(nextHref({})).toBe("/next");
    expect(nextHref({ tab: "browse" })).toBe("/next?tab=browse");
    expect(nextHref({ tab: "what-if", add: "x" })).toBe("/next?tab=what-if&add=x");
    expect(compareHref("chase-sapphire")).toBe("/next?tab=compare&card=chase-sapphire");
    expect(findCardHref("dining")).toBe("/next?tab=compare&category=dining");
  });
});

describe("categoryCentsPerDollar", () => {
  it("uses the category rule, else the everywhere rate, at the default point value", () => {
    const c = card("a", [earn("3", "category", "Dining"), earn("1", "base")], { cpp: "1.5" });
    expect(categoryCentsPerDollar(c, ["Dining"])).toBe(4.5);
    expect(categoryCentsPerDollar(c, ["Gas stations"])).toBe(1.5);
  });

  it("ignores portal and rotating rules", () => {
    const c = card("a", [earn("5", "portal", "Hotels"), earn("5", "rotating"), earn("1", "base")]);
    expect(categoryCentsPerDollar(c, ["Hotels"])).toBe(1);
    expect(categoryCentsPerDollar(card("b", []), ["Hotels"])).toBeNull();
  });
});

describe("suggestForCategory", () => {
  const categories = [
    {
      slug: "travel_general",
      name: "Travel",
      parent: null,
      description: null,
      apple_pay_accepted: true,
    },
    {
      slug: "airfare",
      name: "Airfare",
      parent: "travel_general",
      description: null,
      apple_pay_accepted: true,
    },
  ];
  const cards = [
    card("flat", [earn("2", "base")]),
    card("travel", [earn("3", "category", "Travel"), earn("1", "base")], { fee: 9500 }),
    card("air", [earn("3", "category", "Airfare"), earn("1", "base")]),
    card("held", [earn("5", "category", "Airfare")]),
    card("gone", [earn("9", "category", "Airfare")], { status: "discontinued" }),
  ];

  it("ranks by rate (parent categories count), then lower fee, skipping held and closed cards", () => {
    const out = suggestForCategory(cards, "airfare", categories, { exclude: ["held"] });
    expect(out.map((s) => [s.card.slug, s.centsPerDollar, s.bonus])).toEqual([
      ["air", 3, true],
      ["travel", 3, true],
      ["flat", 2, false],
    ]);
  });

  it("returns nothing for an unknown category", () => {
    expect(suggestForCategory(cards, "nope", categories)).toEqual([]);
  });
});

describe("searchCards", () => {
  const cards = [
    { name: "Sapphire Preferred", issuer: "Chase" },
    { name: "Double Cash", issuer: "Citi" },
  ];
  it("matches every word against name and issuer", () => {
    expect(searchCards(cards, "chase sapph")).toEqual([cards[0]]);
    expect(searchCards(cards, "CITI")).toEqual([cards[1]]);
    expect(searchCards(cards, "  ")).toEqual([]);
  });
});
