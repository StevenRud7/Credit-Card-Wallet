import { todayIso } from "@rp/shared/format";
import { fireEvent, screen, waitFor } from "expo-router/testing-library";

import { BillScreen } from "@/features/spending/bill-screen";
import { CATEGORIES, WALLET } from "@/features/spending/test-fixtures";
import { headerItem, pressHeaderButton } from "@/features/spending/test-utils";
import { mockApi } from "@/test/api-mock";
import { renderScreen } from "@/test/render";

const NETFLIX = {
  slug: "netflix",
  name: "Netflix",
  aliases: [],
  default_category: { slug: "streaming", name: "Streaming" },
  confidence: "high" as const,
};

describe("BillScreen", () => {
  it("adds a recurring bill with the amount in integer cents", async () => {
    const calls = mockApi({
      "GET /api/v1/wallet/cards": WALLET,
      "GET /api/v1/catalog/categories": CATEGORIES,
      "GET /api/v1/catalog/merchants": [NETFLIX],
      "POST /api/v1/recurring": { id: "b1" },
    });
    await renderScreen({ bill: BillScreen }, { initialUrl: "/bill" });

    const merchant = await screen.findByLabelText("Merchant");
    await fireEvent(merchant, "focus");
    await fireEvent.changeText(merchant, "Netf");
    await fireEvent.press(await screen.findByLabelText("Netflix, Streaming"));
    expect(headerItem("Add")).toMatchObject({ disabled: true });
    await fireEvent.changeText(screen.getByLabelText("Amount ($)"), "15.99");
    await fireEvent.press(await screen.findByLabelText("Apple Card"));
    expect(headerItem("Add")).toMatchObject({ disabled: false });

    await pressHeaderButton("Add");
    await waitFor(() => {
      expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
    });
    const post = calls.find((c) => c.method === "POST");
    expect(post?.path).toBe("/api/v1/recurring");
    expect((post?.options as { body: unknown }).body).toEqual({
      merchant_slug: "netflix",
      merchant_text: "Netflix",
      category_slug: "streaming",
      amount_cents: 1599,
      frequency: "monthly",
      first_charge_on: todayIso(),
      user_card_id: "c1",
    });
  });
});
