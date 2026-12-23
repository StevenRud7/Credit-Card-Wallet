import { act, fireEvent, screen, waitFor } from "expo-router/testing-library";
import { Alert } from "react-native";

import { SpendingScreen } from "@/features/spending/spending-screen";
import { appleCard, CATEGORIES, ONE_MEMBER, tx, WALLET } from "@/features/spending/test-fixtures";
import { pressMenuAction, typeInSearchBar } from "@/features/spending/test-utils";
import { mockApi, type ApiCall } from "@/test/api-mock";
import { renderScreen } from "@/test/render";

const TXS = [
  tx("t1", "Costco", "2026-12-20", 12500, {
    merchant: { slug: "costco", name: "Costco" },
    category: { slug: "wholesale_clubs", name: "Wholesale clubs" },
  }),
  tx("t2", "Blue Bottle", "2026-12-02", 650),
  tx("t3", "Trader Joe's", "2026-11-28", 4321, {
    category: { slug: "groceries", name: "Groceries" },
    card: { id: "c2", name: "Amex Gold", nickname: null, color: "#c9a24b" },
  }),
  tx("t4", "Return", "2026-11-03", 1000, { kind: "refund" }),
];

interface TxQuery {
  user_card_id?: string;
  category?: string;
  q?: string;
}

function routes() {
  return {
    "GET /api/v1/wallet/cards": WALLET,
    "GET /api/v1/catalog/categories": CATEGORIES,
    "GET /api/v1/household/members": ONE_MEMBER,
    "GET /api/v1/transactions": (o: { params: { query: TxQuery } }) => {
      const q = o.params.query;
      const items = TXS.filter(
        (t) =>
          (!q.user_card_id || t.card?.id === q.user_card_id) &&
          (!q.category || t.category.slug === q.category) &&
          (!q.q || t.merchant_text.toLowerCase().includes(q.q.toLowerCase())),
      );
      return {
        transactions: items,
        total_count: items.length,
        purchases_cents: items
          .filter((t) => t.kind === "purchase")
          .reduce((n, t) => n + t.amount_cents, 0),
        refunds_cents: items
          .filter((t) => t.kind === "refund")
          .reduce((n, t) => n + t.amount_cents, 0),
      };
    },
    "DELETE /api/v1/transactions/{transaction_id}": null,
  };
}

const txQueries = (calls: ApiCall[]) =>
  calls
    .filter((c) => c.method === "GET" && c.path === "/api/v1/transactions")
    .map((c) => (c.options as { params: { query: TxQuery } }).params.query);

describe("SpendingScreen", () => {
  it("groups purchases by month, newest first, with totals", async () => {
    mockApi(routes());
    await renderScreen({ spending: SpendingScreen }, { initialUrl: "/spending" });
    expect(await screen.findByText("December 2026")).toBeTruthy();
    expect(screen.getByText("November 2026")).toBeTruthy();
    // Month nets: purchases minus refunds.
    expect(screen.getByText("$131.50")).toBeTruthy();
    expect(screen.getByText("$33.21")).toBeTruthy();
    expect(screen.getByText("4 transactions · $174.71 spent · $10.00 refunded")).toBeTruthy();
    expect(screen.getByText("−$10.00")).toBeTruthy();
    expect(
      screen.getByLabelText("Costco, $125.00, Dec 20, 2026, Wholesale clubs, Apple Card"),
    ).toBeTruthy();
    expect(screen.getByText(/Import a CSV on the website/)).toBeTruthy();
    expect(screen.getByText(/Not financial advice/)).toBeTruthy();
  });

  it("filters by card from the menu, shows it, and clears it", async () => {
    const calls = mockApi(routes());
    await renderScreen({ spending: SpendingScreen }, { initialUrl: "/spending" });
    await screen.findByText("December 2026");
    await pressMenuAction("Filter", "Amex Gold");
    await waitFor(() => {
      expect(txQueries(calls).at(-1)).toMatchObject({ user_card_id: "c2", offset: 0, limit: 50 });
    });
    expect(await screen.findByLabelText("Card: Amex Gold. Remove filter")).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByText("Costco")).toBeNull();
    });
    expect(screen.getByText("Trader Joe's")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Clear"));
    await waitFor(() => {
      expect(screen.getByText("Costco")).toBeTruthy();
    });
    expect(screen.queryByLabelText("Card: Amex Gold. Remove filter")).toBeNull();
  });

  it("reads filters from the URL and searches merchants from the search bar", async () => {
    const calls = mockApi(routes());
    await renderScreen(
      { spending: SpendingScreen },
      { initialUrl: "/spending?category=groceries" },
    );
    expect(await screen.findByText("Trader Joe's")).toBeTruthy();
    expect(screen.getByLabelText("Category: Groceries. Remove filter")).toBeTruthy();
    expect(screen.queryByText("Blue Bottle")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Clear"));
    await screen.findByText("Blue Bottle");
    await typeInSearchBar("blue");
    await waitFor(() => {
      expect(txQueries(calls).at(-1)).toMatchObject({ q: "blue" });
    });
    await waitFor(() => {
      expect(screen.queryByText("Costco")).toBeNull();
    });
    expect(screen.getByText("Blue Bottle")).toBeTruthy();
  });

  it("shows a reset when nothing matches the filters", async () => {
    mockApi(routes());
    await renderScreen(
      { spending: SpendingScreen },
      { initialUrl: `/spending?card=${appleCard.id}&category=groceries` },
    );
    expect(await screen.findByText("Nothing matches")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Clear filters"));
    expect(await screen.findByText("Costco")).toBeTruthy();
  });

  it("asks before deleting a purchase", async () => {
    const calls = mockApi(routes());
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
    await renderScreen({ spending: SpendingScreen }, { initialUrl: "/spending" });
    const row = await screen.findByLabelText("Blue Bottle, $6.50, Dec 2, 2026, Dining, Apple Card");
    await fireEvent(row, "accessibilityAction", { nativeEvent: { actionName: "delete" } });
    expect(alert).toHaveBeenCalledTimes(1);
    const [title, , buttons] = alert.mock.calls[0] ?? [];
    expect(title).toBe("Delete Blue Bottle?");
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    const destructive = buttons?.find((b) => b.style === "destructive");
    await act(() => {
      destructive?.onPress?.();
    });
    await waitFor(() => {
      expect(calls.find((c) => c.method === "DELETE")?.options).toEqual({
        params: { path: { transaction_id: "t2" } },
      });
    });
  });

  it("invites you to log spending when there is none", async () => {
    mockApi({
      ...routes(),
      "GET /api/v1/transactions": {
        transactions: [],
        total_count: 0,
        purchases_cents: 0,
        refunds_cents: 0,
      },
    });
    await renderScreen({ spending: SpendingScreen }, { initialUrl: "/spending" });
    expect(await screen.findByText("No spending yet")).toBeTruthy();
    expect(screen.getByLabelText("Log spending")).toBeTruthy();
  });
});
