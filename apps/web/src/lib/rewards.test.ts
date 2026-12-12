import { describe, expect, it } from "vitest";

import { capturePercent, rangeFor } from "@/lib/rewards";

describe("rewards dashboard helpers", () => {
  it("turns presets into date ranges", () => {
    expect(rangeFor("6m", "2026-12-13")).toEqual({});
    expect(rangeFor("12m", "2026-12-13")).toEqual({ from: "2026-01-01", to: "2026-12-13" });
    expect(rangeFor("12m", "2027-03-02")).toEqual({ from: "2026-04-01", to: "2027-03-02" });
    expect(rangeFor("ytd", "2027-03-02")).toEqual({ from: "2027-01-01", to: "2027-03-02" });
    expect(rangeFor("month", "2027-03-02")).toEqual({ from: "2027-03-01", to: "2027-03-02" });
  });

  it("computes the captured share", () => {
    expect(capturePercent(425, 663)).toBe(64);
    expect(capturePercent(0, 0)).toBeNull();
    expect(capturePercent(-50, 100)).toBe(0);
  });
});
