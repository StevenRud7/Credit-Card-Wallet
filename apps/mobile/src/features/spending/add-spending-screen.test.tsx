import { todayIso } from "@rp/shared/format";
import { router } from "expo-router";
import { act, fireEvent, screen, waitFor } from "expo-router/testing-library";
import { Alert, Text } from "react-native";

import { AddSpendingScreen } from "@/features/spending/add-spending-screen";
import {
  bestCard,
  CATEGORIES,
  COSTCO,
  ONE_MEMBER,
  tx,
  WALLET,
} from "@/features/spending/test-fixtures";
import { headerItem, pressHeaderButton } from "@/features/spending/test-utils";
import { TX_KEY } from "@/lib/keys";
import { mockApi, type ApiCall } from "@/test/api-mock";
import { renderScreen, testQueryClient } from "@/test/render";

function routes() {
  return {
    "GET /api/v1/wallet/cards": WALLET,
    "GET /api/v1/catalog/categories": CATEGORIES,
    "GET /api/v1/household/members": ONE_MEMBER,
    "GET /api/v1/quick-add": { presets: [] },
    "GET /api/v1/catalog/merchants": [COSTCO],
    "GET /api/v1/rewards/best-card": bestCard(COSTCO),
    "POST /api/v1/transactions": (o: { body: Record<string, unknown> }) =>
      tx("new", "Costco", todayIso(), o.body.amount_cents as number),
    "PATCH /api/v1/transactions/{transaction_id}": tx("t1", "Blue Bottle", "2026-12-02", 900),
  };
}

const writes = (calls: ApiCall[], method: string) => calls.filter((c) => c.method === method);

describe("AddSpendingScreen", () => {
  it("logs a purchase with the exact body in integer cents, using the best card", async () => {
    const calls = mockApi(routes());
    await renderScreen({ "add-spending": AddSpendingScreen }, { initialUrl: "/add-spending" });

    await fireEvent.changeText(await screen.findByLabelText("Amount in dollars"), "42.5");
    const merchant = screen.getByLabelText("Merchant");
    await fireEvent(merchant, "focus");
    await fireEvent.changeText(merchant, "Cos");
    await fireEvent.press(await screen.findByLabelText("Costco, Wholesale clubs"));

    expect(await screen.findByText("Best: Amex Gold")).toBeTruthy();
    expect(screen.getByText(/4\.0¢ per \$1/)).toBeTruthy();
    await fireEvent.press(screen.getByText("Use"));
    expect(await screen.findByText("That's your best card here: 4.0¢ per $1.")).toBeTruthy();

    await pressHeaderButton("Add");
    await waitFor(() => {
      expect(writes(calls, "POST")).toHaveLength(1);
    });
    const post = writes(calls, "POST")[0];
    expect(post?.path).toBe("/api/v1/transactions");
    expect((post?.options as { body: unknown }).body).toEqual({
      occurred_on: todayIso(),
      amount_cents: 4250,
      kind: "purchase",
      merchant_slug: "costco",
      merchant_text: "Costco",
      category_slug: "wholesale_clubs",
      user_card_id: "c2",
      note: null,
      via_portal: false,
      paid_with_apple_pay: null,
      source: "manual",
    });
  });

  it("asks about Apple Pay on Apple Card, but not on bills", async () => {
    const calls = mockApi(routes());
    await renderScreen({ "add-spending": AddSpendingScreen }, { initialUrl: "/add-spending" });
    await fireEvent.changeText(await screen.findByLabelText("Amount in dollars"), "20");
    await fireEvent.changeText(screen.getByLabelText("Merchant"), "Corner deli");
    // Amex Gold has no Apple Pay rates: no switch.
    await fireEvent.press(await screen.findByRole("radio", { name: /^Amex Gold/ }));
    expect(screen.queryByLabelText("Paid with Apple Pay")).toBeNull();
    // Apple Card: the switch starts from the card's setting (on); turning it off is sent.
    await fireEvent.press(screen.getByRole("radio", { name: /^Apple Card/ }));
    const toggle = await screen.findByLabelText("Paid with Apple Pay");
    expect(toggle.props.value).toBe(true);
    await fireEvent(toggle, "valueChange", false);
    await pressHeaderButton("Add");
    await waitFor(() => {
      expect(writes(calls, "POST")).toHaveLength(1);
    });
    expect(
      (writes(calls, "POST")[0]?.options as { body: Record<string, unknown> }).body,
    ).toMatchObject({ user_card_id: "c1", paid_with_apple_pay: false });
  });

  it("explains bills instead of asking", async () => {
    mockApi(routes());
    await renderScreen(
      { "add-spending": AddSpendingScreen },
      { initialUrl: "/add-spending?card=c1&category=utilities" },
    );
    expect(
      await screen.findByText(
        /Utilities earn this card's regular rate: bills usually can't be paid with Apple Pay\./,
      ),
    ).toBeTruthy();
    expect(screen.queryByLabelText("Paid with Apple Pay")).toBeNull();
  });

  it("keeps Add disabled until the purchase is valid", async () => {
    mockApi(routes());
    await renderScreen({ "add-spending": AddSpendingScreen }, { initialUrl: "/add-spending" });
    const amount = await screen.findByLabelText("Amount in dollars");
    expect(headerItem("Add")).toMatchObject({ disabled: true });
    await fireEvent.changeText(amount, "12");
    expect(headerItem("Add")).toMatchObject({ disabled: true });
    await fireEvent.changeText(screen.getByLabelText("Merchant"), "Corner deli");
    expect(headerItem("Add")).toMatchObject({ disabled: false });
  });

  it("edits a purchase from the list cache with ?id= and PATCHes it", async () => {
    const calls = mockApi(routes());
    const client = testQueryClient();
    const existing = tx("t1", "Blue Bottle", "2026-12-02", 650);
    client.setQueryData([...TX_KEY, "list", {}], {
      pages: [{ transactions: [existing], total_count: 1, purchases_cents: 650, refunds_cents: 0 }],
      pageParams: [0],
    });
    await renderScreen(
      { "add-spending": AddSpendingScreen },
      { initialUrl: "/add-spending?id=t1", client },
    );

    const amount = await screen.findByLabelText("Amount in dollars");
    expect(amount.props.value).toBe("6.50");
    expect(screen.getByDisplayValue("Blue Bottle")).toBeTruthy();
    await fireEvent.changeText(amount, "9");
    await pressHeaderButton("Save");

    await waitFor(() => {
      expect(writes(calls, "PATCH")).toHaveLength(1);
    });
    const patch = writes(calls, "PATCH")[0]?.options as {
      params: { path: { transaction_id: string } };
      body: Record<string, unknown>;
    };
    expect(patch.params.path.transaction_id).toBe("t1");
    expect(patch.body).toMatchObject({
      amount_cents: 900,
      occurred_on: "2026-12-02",
      merchant_text: "Blue Bottle",
      user_card_id: "c1",
    });
    expect(writes(calls, "POST")).toHaveLength(0);
  });

  it("explains when an edited purchase isn't in the cache", async () => {
    mockApi(routes());
    await renderScreen(
      { "add-spending": AddSpendingScreen },
      { initialUrl: "/add-spending?id=missing" },
    );
    expect(await screen.findByText("Couldn't open this purchase")).toBeTruthy();
  });

  it("Discard closes the sheet after one question (it used to re-ask forever)", async () => {
    mockApi(routes());
    // Tap Discard (at most 3 times, so a re-asking loop fails the test instead of hanging).
    const alert = jest.spyOn(Alert, "alert").mockImplementation((_title, _msg, buttons) => {
      if (alert.mock.calls.length <= 3) buttons?.find((b) => b.text === "Discard")?.onPress?.();
    });
    await renderScreen(
      { index: () => <Text>Spending list</Text>, "add-spending": AddSpendingScreen },
      { initialUrl: "/" },
    );
    await act(async () => {
      router.push("/add-spending");
      await Promise.resolve();
    });
    await fireEvent.changeText(await screen.findByLabelText("Amount in dollars"), "12");
    await pressHeaderButton("Cancel");
    expect(await screen.findByText("Spending list")).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByLabelText("Amount in dollars")).toBeNull();
    });
    expect(alert).toHaveBeenCalledTimes(1);
    alert.mockRestore();
  });
});
