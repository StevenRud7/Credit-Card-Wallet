import { describe, expect, it } from "vitest";

import { changedOverrides, cppError, timeZones } from "@/lib/settings";

describe("settings helpers", () => {
  it("validates cents-per-point values", () => {
    expect(cppError("")).toBeNull();
    expect(cppError("1.7")).toBeNull();
    expect(cppError("10")).toBeNull();
    expect(cppError("abc")).toBe("Enter a number like 1.5");
    expect(cppError("-1")).toBe("Enter a number like 1.5");
    expect(cppError("11")).toBe("Between 0 and 10 cents");
  });

  it("sends only changed overrides", () => {
    const rows = [
      { slug: "a", override_cpp: null },
      { slug: "b", override_cpp: "1.5" },
      { slug: "c", override_cpp: "2" },
    ];
    expect(changedOverrides(rows, { a: "", b: "1.50", c: "2.2" })).toEqual({ c: "2.2" });
    expect(changedOverrides(rows, { a: "1.8", b: "" })).toEqual({ a: "1.8", b: null });
    expect(changedOverrides(rows, {})).toEqual({});
  });

  it("lists time zones including the current one", () => {
    expect(timeZones("America/New_York")).toContain("America/New_York");
    expect(timeZones("Etc/Unknown")[0]).toBe("Etc/Unknown");
  });
});
