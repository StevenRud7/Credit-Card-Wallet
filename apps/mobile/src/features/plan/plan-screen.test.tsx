import { screen, waitFor } from "expo-router/testing-library";

import { household, plan } from "@/features/plan/fixtures";
import { PlanScreen } from "@/features/plan/plan-screen";
import { mockApi } from "@/test/api-mock";
import { renderScreen } from "@/test/render";

describe("PlanScreen", () => {
  it("shows the next card with its reasons, the loan pause and each member's 5/24", async () => {
    const calls = mockApi({
      "GET /api/v1/planner": plan,
      "GET /api/v1/household/members": household,
      "GET /api/v1/catalog/cards": { cards: [] },
      "GET /api/v1/planner/applications": { applications: [] },
    });
    await renderScreen({ index: PlanScreen });

    expect(await screen.findByText("Earns 3x on your $6,000 a year of dining.")).toBeTruthy();
    expect(screen.getAllByText("Sapphire Preferred").length).toBeGreaterThan(0);
    expect(screen.getByText("Top pick")).toBeTruthy();
    expect(screen.getByText("Counts toward Chase's 5/24.")).toBeTruthy();
    expect(screen.getByText("$850.00")).toBeTruthy();

    // Which spending the plan uses.
    expect(screen.getByText("Based on your last 12 months of spending.")).toBeTruthy();

    // The loan pause.
    expect(screen.getByText("Before your mortgage")).toBeTruthy();

    // Why not now, with the next eligible date.
    expect(screen.getByText("You opened an Amex card in the last 90 days.")).toBeTruthy();
    expect(screen.getByText("Eligible again Jun 1, 2027")).toBeTruthy();

    // Each member's 5/24 standing.
    expect(screen.getByLabelText(/^Alex \(you\): Under 5\/24/)).toBeTruthy();
    expect(screen.getByLabelText(/^Sam: At 5\/24/)).toBeTruthy();

    // The tools, as tiles up top; the planner's own rows close the page.
    for (const tool of [
      "Compare: A card vs yours",
      "Two cards: Head to head",
      "What if: Add or drop cards",
      "Browse: Every card",
    ]) {
      expect(screen.getByRole("button", { name: tool })).toBeTruthy();
    }
    expect(screen.getByText("Planner settings")).toBeTruthy();
    await waitFor(() => {
      expect(screen.getAllByText(/Not financial advice/).length).toBeGreaterThan(0);
    });

    const planCall = calls.find((c) => c.path === "/api/v1/planner");
    expect(planCall?.options).toEqual({ params: { query: { months: 12 } } });
  });

  it("explains when no card fits", async () => {
    mockApi({
      "GET /api/v1/planner": {
        ...plan,
        months: [],
        candidates: [],
        pause_starts_on: null,
        pause_ends_on: null,
      },
      "GET /api/v1/household/members": { members: [household.members[0]] },
      "GET /api/v1/catalog/cards": { cards: [] },
      "GET /api/v1/planner/applications": { applications: [] },
    });
    await renderScreen({ index: PlanScreen });
    expect(await screen.findByText("No card fits this plan yet")).toBeTruthy();
    expect(screen.queryByText("Before your mortgage")).toBeNull();
  });
});
