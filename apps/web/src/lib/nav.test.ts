import { describe, expect, it } from "vitest";

import { isNavActive, PRIMARY_NAV } from "@/lib/nav";

function activeLabel(pathname: string): string[] {
  return PRIMARY_NAV.filter((item) => isNavActive(item, pathname)).map((item) => item.label);
}

describe("primary navigation", () => {
  it("has at most five destinations", () => {
    expect(PRIMARY_NAV.length).toBeLessThanOrEqual(5);
  });

  it("marks exactly one destination by path prefix", () => {
    expect(activeLabel("/")).toEqual(["Overview"]);
    expect(activeLabel("/wallet")).toEqual(["My cards"]);
    expect(activeLabel("/wallet/3f2a/credits")).toEqual(["My cards"]);
    expect(activeLabel("/coverage")).toEqual(["Coverage"]);
    expect(activeLabel("/spending")).toEqual(["Spending"]);
    expect(activeLabel("/next")).toEqual(["Next card"]);
    expect(activeLabel("/cards")).toEqual(["Next card"]);
    expect(activeLabel("/cards/chase-sapphire-preferred")).toEqual(["Next card"]);
  });

  it("does not match lookalike prefixes", () => {
    expect(activeLabel("/wallets")).toEqual([]);
    expect(activeLabel("/cardsharp")).toEqual([]);
  });

  it("leaves account pages unmarked", () => {
    for (const path of ["/settings", "/account", "/changelog", "/credits", "/admin"]) {
      expect(activeLabel(path), path).toEqual([]);
    }
  });
});
