import { describe, expect, it } from "vitest";

import { formatUsd } from "@/lib/format";
import { daysText, frequencyText, percentOf, signedUsd } from "@/lib/trackers";

describe("tracker helpers", () => {
  it("describes credit frequencies", () => {
    expect(frequencyText("monthly", null)).toBe("a month");
    expect(frequencyText("every_n_years", 4)).toBe("every 4 years");
  });

  it("computes clamped percentages", () => {
    expect(percentOf(150000, 400000)).toBe(38);
    expect(percentOf(500, 400)).toBe(100);
    expect(percentOf(0, 0)).toBe(0);
    expect(percentOf(1, 0)).toBe(100);
  });

  it("describes days and signed money", () => {
    expect(daysText(0)).toBe("today");
    expect(daysText(1)).toBe("tomorrow");
    expect(daysText(9)).toBe("in 9 days");
    expect(signedUsd(-7000, formatUsd)).toBe("-$70.00");
    expect(signedUsd(2500, formatUsd)).toBe("+$25.00");
  });
});
