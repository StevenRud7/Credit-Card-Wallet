import {
  addMonths,
  dateToIso,
  DEFAULT_SPENDING,
  fiveTwentyFour,
  isoToDate,
  pauseTitle,
  rankFits,
  spendingInput,
} from "@/features/plan/logic";

describe("spendingInput", () => {
  it("uses logged spending by default", () => {
    expect(spendingInput(DEFAULT_SPENDING)).toEqual({ basis: "auto", usage_pct: 50 });
  });

  it("turns budget rows into yearly cents, with the member", () => {
    expect(
      spendingInput({
        ...DEFAULT_SPENDING,
        source: "profile",
        memberId: "m2",
        rows: [
          { category: "dining", dollars: "1,200" },
          { category: "groceries", dollars: "" },
        ],
      }),
    ).toEqual({ basis: "auto", usage_pct: 50, member_id: "m2", profile: { dining: 120000 } });
  });

  it("says what to fix", () => {
    expect(spendingInput({ ...DEFAULT_SPENDING, source: "profile" })).toEqual({
      error: "Add yearly spending for a category.",
    });
  });
});

describe("fiveTwentyFour", () => {
  it("counts room under 5/24 and flags at or over", () => {
    expect(fiveTwentyFour(4)).toMatchObject({
      label: "Under 5/24",
      detail: "1 more card before 5/24",
    });
    expect(fiveTwentyFour(5)).toMatchObject({ label: "At 5/24", tone: "warning" });
    expect(fiveTwentyFour(7).label).toBe("Over 5/24");
  });
});

describe("dates", () => {
  it("round-trips calendar dates and adds months", () => {
    expect(dateToIso(isoToDate("2027-03-09"))).toBe("2027-03-09");
    expect(addMonths("2026-08-31", 6)).toBe("2027-02-28");
  });
});

describe("pauseTitle and rankFits", () => {
  it("names the loan pause", () => {
    expect(pauseTitle("mortgage")).toBe("Before your mortgage");
    expect(pauseTitle("auto")).toBe("Before your auto loan");
  });

  it("ranks by yearly or first-year net", () => {
    const a = { card: { name: "A" }, steady_state_net_cents: 100, first_year_net_cents: 900 };
    const b = { card: { name: "B" }, steady_state_net_cents: 300, first_year_net_cents: 200 };
    expect(rankFits([a, b], "yearly").map((r) => r.card.name)).toEqual(["B", "A"]);
    expect(rankFits([a, b], "first").map((r) => r.card.name)).toEqual(["A", "B"]);
  });
});
