import { describe, expect, it } from "vitest";

import { centsToInput, parseDollarsToCents } from "@/lib/format";

describe("dollar amounts", () => {
  it("parses typed amounts to integer cents", () => {
    expect(parseDollarsToCents("42.5")).toBe(4250);
    expect(parseDollarsToCents("$1,234.56")).toBe(123456);
    expect(parseDollarsToCents(" 7 ")).toBe(700);
    expect(parseDollarsToCents("0.05")).toBe(5);
    expect(parseDollarsToCents("12.345")).toBeNull();
    expect(parseDollarsToCents("-3")).toBeNull();
    expect(parseDollarsToCents("abc")).toBeNull();
    expect(parseDollarsToCents("")).toBeNull();
  });

  it("formats cents back for editing", () => {
    expect(centsToInput(4250)).toBe("42.50");
    expect(centsToInput(5)).toBe("0.05");
  });
});
