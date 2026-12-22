import { fireEvent, screen, waitFor } from "expo-router/testing-library";

import { profile } from "@/features/plan/fixtures";
import { PlannerSettingsScreen } from "@/features/plan/planner-settings-screen";
import { mockApi } from "@/test/api-mock";
import { renderScreen } from "@/test/render";

describe("PlannerSettingsScreen", () => {
  it("saves the same body as the web form", async () => {
    const calls = mockApi({
      "GET /api/v1/planner/profile": profile,
      "PUT /api/v1/planner/profile": profile,
    });
    await renderScreen(
      { "planner-settings": PlannerSettingsScreen },
      { initialUrl: "/planner-settings?member=m2" },
    );
    const perYear = await screen.findByLabelText("New cards a year");
    await fireEvent.changeText(perYear, "3");
    await fireEvent.changeText(screen.getByLabelText("Days between"), "120");
    await fireEvent.press(screen.getByText("Save and replan"));

    await waitFor(() => {
      expect(calls.some((c) => c.method === "PUT")).toBe(true);
    });
    const put = calls.find((c) => c.method === "PUT");
    expect(put?.options).toEqual({
      params: { query: { member_id: "m2" } },
      body: {
        score_range: "740-799",
        loan_type: "mortgage",
        loan_date: "2027-09-01",
        pause_months: 6,
        max_new_per_year: 3,
        spacing_days: 120,
      },
    });
  });

  it("explains a bad value and doesn't save", async () => {
    const calls = mockApi({ "GET /api/v1/planner/profile": profile });
    await renderScreen(
      { "planner-settings": PlannerSettingsScreen },
      { initialUrl: "/planner-settings" },
    );
    await fireEvent.changeText(await screen.findByLabelText("Days between"), "400");
    expect(screen.getByText("Spacing: a whole number of days, 0 to 365.")).toBeTruthy();
    await fireEvent.press(screen.getByText("Save and replan"));
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });
});
