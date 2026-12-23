import { fireEvent, screen, waitFor } from "expo-router/testing-library";
import { Alert, type AlertButton } from "react-native";

import { AddApplicationScreen } from "@/features/plan/add-application-screen";
import { ApplicationsScreen } from "@/features/plan/applications-screen";
import { catalogCard, household, member } from "@/features/plan/fixtures";
import { mockApi } from "@/test/api-mock";
import { renderScreen } from "@/test/render";

const application = {
  id: "a1",
  member,
  card: {
    slug: "amex-gold",
    name: "Gold Card",
    issuer: "American Express",
    color: "#c9a45c",
    annual_fee_cents: 32500,
    last_verified_on: "2026-11-20",
  },
  card_text: null,
  issuer: "American Express",
  applied_on: "2026-10-02",
  result: "approved",
  bonus_received_on: null,
};

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

describe("Applications", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("deletes an application after confirming", async () => {
    const alert = jest
      .spyOn(Alert, "alert")
      .mockImplementation((_title, _message, buttons?: AlertButton[]) => {
        buttons?.find((b) => b.style === "destructive")?.onPress?.();
      });
    const calls = mockApi({
      "GET /api/v1/planner/applications": { applications: [application] },
      "GET /api/v1/household/members": { members: [household.members[0]] },
      "DELETE /api/v1/planner/applications/{application_id}": null,
    });
    await renderScreen({ applications: ApplicationsScreen }, { initialUrl: "/applications" });
    expect(await screen.findByText("Gold Card")).toBeTruthy();
    expect(screen.getByText("Approved")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Delete Gold Card"));
    expect(alert).toHaveBeenCalledWith(
      "Delete Gold Card?",
      expect.stringContaining("Applied Oct 2, 2026"),
      expect.any(Array),
    );
    await waitFor(() => {
      expect(calls.find((c) => c.method === "DELETE")?.options).toEqual({
        params: { path: { application_id: "a1" } },
      });
    });
  });

  it("shows what to do when there are none", async () => {
    mockApi({
      "GET /api/v1/planner/applications": { applications: [] },
      "GET /api/v1/household/members": { members: [household.members[0]] },
    });
    await renderScreen({ applications: ApplicationsScreen }, { initialUrl: "/applications" });
    expect(await screen.findByText("No applications yet")).toBeTruthy();
    expect(screen.getByText("Add an application")).toBeTruthy();
  });

  it("adds an application picked from the catalog", async () => {
    const calls = mockApi({
      "GET /api/v1/catalog/cards": {
        cards: [
          catalogCard("chase-sapphire-preferred", "Sapphire Preferred", "Chase"),
          catalogCard("citi-double-cash", "Double Cash", "Citi"),
        ],
      },
      "GET /api/v1/household/members": { members: [household.members[0]] },
      "POST /api/v1/planner/applications": application,
    });
    await renderScreen(
      { "add-application": AddApplicationScreen },
      { initialUrl: "/add-application" },
    );
    await fireEvent.changeText(await screen.findByLabelText("Card name"), "sapphire");
    await fireEvent.press(await screen.findByText("Sapphire Preferred"));
    await fireEvent.press(screen.getByText("Add application"));

    await waitFor(() => {
      expect(calls.find((c) => c.method === "POST")?.options).toEqual({
        body: {
          member_id: null,
          card_slug: "chase-sapphire-preferred",
          card_text: null,
          applied_on: today(),
          result: "approved",
          bonus_received_on: null,
        },
      });
    });
  });

  it("keeps a typed card name when it isn't in the catalog", async () => {
    const calls = mockApi({
      "GET /api/v1/catalog/cards": { cards: [] },
      "GET /api/v1/household/members": { members: [household.members[0]] },
      "POST /api/v1/planner/applications": application,
    });
    await renderScreen(
      { "add-application": AddApplicationScreen },
      { initialUrl: "/add-application" },
    );
    await fireEvent.changeText(await screen.findByLabelText("Card name"), "Store card");
    await fireEvent.press(screen.getByText("Add application"));
    await waitFor(() => {
      expect(calls.find((c) => c.method === "POST")?.options).toMatchObject({
        body: { card_slug: null, card_text: "Store card" },
      });
    });
  });
});
