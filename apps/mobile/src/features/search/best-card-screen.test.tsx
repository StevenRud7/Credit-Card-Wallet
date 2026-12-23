import { screen, waitFor } from "expo-router/testing-library";

import { BestCardScreen } from "@/features/search/best-card-screen";
import {
  bestCard,
  CATEGORIES,
  COSTCO,
  ONE_MEMBER,
  WALLET,
} from "@/features/spending/test-fixtures";
import { typeInSearchBar } from "@/features/spending/test-utils";
import { mockApi, type ApiCall } from "@/test/api-mock";
import { renderScreen } from "@/test/render";

interface BestQuery {
  merchant?: string;
  category?: string;
  amount_cents: number;
  portal: boolean;
}

function routes() {
  return {
    "GET /api/v1/wallet/cards": WALLET,
    "GET /api/v1/catalog/categories": CATEGORIES,
    "GET /api/v1/household/members": ONE_MEMBER,
    "GET /api/v1/catalog/merchants": (o: { params: { query: { query: string } } }) =>
      "costco".startsWith(o.params.query.query.toLowerCase()) ? [COSTCO] : [],
    "GET /api/v1/rewards/best-card": (o: { params: { query: BestQuery } }) =>
      o.params.query.merchant
        ? bestCard(COSTCO)
        : bestCard(null, { slug: "dining", name: "Dining" }),
  };
}

const bestQueries = (calls: ApiCall[]) =>
  calls
    .filter((c) => c.path === "/api/v1/rewards/best-card")
    .map((c) => (c.options as { params: { query: BestQuery } }).params.query);

describe("BestCardScreen", () => {
  it("ranks your cards for a category typed in the search bar", async () => {
    const calls = mockApi(routes());
    await renderScreen({ search: BestCardScreen }, { initialUrl: "/search" });
    await typeInSearchBar("dining");

    expect(await screen.findByText("USE THIS CARD")).toBeTruthy();
    expect(screen.getByText("Dining, on $100.00")).toBeTruthy();
    expect(screen.getByText("4x at this category · Membership Rewards")).toBeTruthy();
    expect(bestQueries(calls).at(-1)).toEqual({
      category: "dining",
      amount_cents: 10000,
      portal: false,
    });
    expect(screen.getByText(/Not financial advice/)).toBeTruthy();
  });

  it("prefills and runs a search from the /search?q= deep link", async () => {
    const calls = mockApi(routes());
    await renderScreen({ search: BestCardScreen }, { initialUrl: "/search?q=Costco" });

    expect(await screen.findByText("USE THIS CARD")).toBeTruthy();
    expect(screen.getByText("Costco · Wholesale clubs, on $100.00")).toBeTruthy();
    expect(screen.getAllByText("Amex Gold").length).toBeGreaterThan(0);
    expect(screen.getByText("$4.00")).toBeTruthy();
    expect(screen.getByText("About Costco")).toBeTruthy();
    await waitFor(() => {
      expect(bestQueries(calls).at(-1)).toEqual({
        merchant: "costco",
        amount_cents: 10000,
        portal: false,
      });
    });
  });
});
