import { fireEvent, screen, waitFor } from "expo-router/testing-library";

import { AddCardSheet } from "@/features/cards/add-card-sheet";
import {
  catalogCard,
  catalogResponse,
  oneMember,
  sapphireCatalog,
  twoMembers,
  walletCard,
} from "@/features/cards/fixtures";
import { mockApi } from "@/test/api-mock";
import { renderScreen } from "@/test/render";

const Hub = () => null;
const routes = { "add-card": AddCardSheet, "wallet/[id]": Hub };

describe("AddCardSheet", () => {
  it("finds a card in the catalog and shows the details form", async () => {
    mockApi({
      "GET /api/v1/catalog/cards": catalogResponse([catalogCard(), sapphireCatalog]),
      "GET /api/v1/wallet/cards": { cards: [walletCard()] },
      "GET /api/v1/household/members": oneMember,
    });
    await renderScreen(routes, { initialUrl: "/add-card" });
    expect(await screen.findByText("Chase Sapphire Preferred")).toBeTruthy();
    expect(screen.getByText("In your cards")).toBeTruthy();
    expect(screen.getByText("2 cards.")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Find your card"), "chase");
    expect(screen.queryByText("Apple Card")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: /^Chase Sapphire Preferred/ }));
    expect(await screen.findByText("Opened on")).toBeTruthy();
    expect(screen.getByText("Counts toward 5/24")).toBeTruthy();
    // No Apple Pay-only rates on this card, and one household member: no extra rows.
    expect(screen.queryByText("I pay with Apple Pay")).toBeNull();
    expect(screen.queryByText("Household member")).toBeNull();
  });

  it("adds a preselected card with the web's body, then opens its hub", async () => {
    const calls = mockApi({
      "GET /api/v1/catalog/cards": catalogResponse([catalogCard(), sapphireCatalog]),
      "GET /api/v1/wallet/cards": { cards: [] },
      "GET /api/v1/household/members": twoMembers,
      "POST /api/v1/wallet/cards": walletCard({ id: "new1" }),
    });
    await renderScreen(routes, { initialUrl: "/add-card?slug=apple-card" });
    expect(await screen.findByText("I pay with Apple Pay")).toBeTruthy();
    expect(screen.getByText("Household member")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Nickname"), "  Everyday ");
    await fireEvent(screen.getByLabelText("I pay with Apple Pay"), "valueChange", false);
    await fireEvent.press(screen.getByRole("button", { name: "Add Apple Card" }));
    await waitFor(() => {
      expect(calls.some((c) => c.method === "POST")).toBe(true);
    });
    const post = calls.find((c) => c.method === "POST");
    expect(post?.path).toBe("/api/v1/wallet/cards");
    expect(post?.options).toEqual({
      body: {
        card_slug: "apple-card",
        opened_on: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) as unknown,
        status: "open",
        counts_toward_524: true,
        pays_with_apple_pay: false,
        member_id: null,
        nickname: "Everyday",
        notes: null,
      },
    });
    await waitFor(() => {
      expect(screen).toHavePathname("/wallet/new1");
    });
  });
});
