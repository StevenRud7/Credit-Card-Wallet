import { fireEvent, screen } from "expo-router/testing-library";

import { CardsScreen } from "@/features/cards/cards-screen";
import { discoverCard, sapphire, twoMembers, walletCard } from "@/features/cards/fixtures";
import { mockApi } from "@/test/api-mock";
import { renderScreen } from "@/test/render";

const Wallet = () => null;

describe("CardsScreen", () => {
  it("offers to add a card when the wallet is empty", async () => {
    mockApi({ "GET /api/v1/wallet/cards": { cards: [] } });
    await renderScreen({ cards: CardsScreen }, { initialUrl: "/cards" });
    expect(await screen.findByText("Add your first card")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add a card" })).toBeTruthy();
    expect(screen.getByText("Browse all cards")).toBeTruthy();
  });

  it("shows open cards as art, past cards as rows, and who holds each", async () => {
    mockApi({
      "GET /api/v1/wallet/cards": {
        cards: [walletCard({ nickname: "Groceries" }), discoverCard, sapphire],
      },
      "GET /api/v1/household/members": twoMembers,
    });
    await renderScreen({ cards: CardsScreen, "wallet/[id]": Wallet }, { initialUrl: "/cards" });
    expect(await screen.findByText("Groceries")).toBeTruthy();
    expect((await screen.findAllByText(/Held by You/)).length).toBe(2);
    // The current quarter isn't activated yet.
    expect(screen.getByText("Activate now")).toBeTruthy();
    expect(screen.getByText("Past cards")).toBeTruthy();
    expect(screen.getByText(/Closed Jun 30, 2026/)).toBeTruthy();
    expect(screen.getAllByText(/Last verified/).length).toBe(3);
    await fireEvent.press(screen.getByRole("button", { name: /^Groceries, Apple Card/ }));
    expect(screen).toHavePathname("/wallet/c1");
  });

  it("opens the credits overview from ?tab=credits", async () => {
    mockApi({
      "GET /api/v1/wallet/cards": { cards: [walletCard()] },
      "GET /api/v1/household/members": twoMembers,
      "GET /api/v1/credits": {
        as_of: "2026-12-23",
        left_soon_cents: 1500,
        items: [
          {
            card: { id: "c1", name: "Apple Card", nickname: null, color: "#d4d6db" },
            key: "dining",
            name: "Dining credit",
            amount_cents: 1500,
            used_cents: 0,
            left_cents: 1500,
            locked: false,
            period_start: "2026-12-01",
            next_reset: "2027-01-01",
            days_until_reset: 9,
            resets_soon: true,
          },
        ],
      },
    });
    await renderScreen({ cards: CardsScreen }, { initialUrl: "/cards?tab=credits" });
    expect(await screen.findByText("Dining credit")).toBeTruthy();
    expect(screen.getByText("Use it or lose it")).toBeTruthy();
    expect(screen.getByText("$15.00 of $15.00 left")).toBeTruthy();
    expect(screen.getByText(/Resets in 9 days/)).toBeTruthy();
  });
});
