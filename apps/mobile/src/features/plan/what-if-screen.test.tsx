import { fireEvent, screen, waitFor } from "expo-router/testing-library";

import {
  blendedBasis,
  catalogCard,
  categories,
  household,
  loggedBasis,
  member,
  totals,
} from "@/features/plan/fixtures";
import { WhatIfScreen } from "@/features/plan/what-if-screen";
import { mockApi, type ApiCall } from "@/test/api-mock";
import { renderScreen } from "@/test/render";

const walletCard = {
  id: "uc1",
  card: {
    slug: "citi-double-cash",
    name: "Double Cash",
    issuer: "Citi",
    network: "Mastercard",
    color: "#5b6b7f",
    program: { slug: "ty", name: "ThankYou", kind: "points", default_cpp: "1" },
    annual_fee_cents: 0,
    last_verified_on: "2026-12-01",
  },
  member,
  opened_on: "2024-01-05",
  closed_on: null,
  status: "open",
  nickname: null,
  notes: null,
  counts_toward_524: true,
  pays_with_apple_pay: false,
  apple_pay_rules: false,
  rotating: [],
  choice: null,
  customized: false,
};

const response = {
  as_of: "2026-12-23",
  period_start: "2025-12-23",
  period_end: "2026-12-23",
  member,
  spending_source: "transactions",
  spending_basis: loggedBasis,
  spend_cents: 2400000,
  usage_pct: "50",
  before: totals(48000, 0),
  after: totals(61000, 32500),
  delta: totals(13000, 32500),
  overlap_pct: "35",
  cards: [
    {
      id: "uc1",
      name: "Double Cash",
      status: "kept",
      slug: "citi-double-cash",
      color: "#5b6b7f",
      before_cents: 48000,
      after_cents: 30000,
      spend_before_cents: 2400000,
      spend_after_cents: 1500000,
    },
    {
      id: "amex-gold",
      name: "Gold Card",
      status: "added",
      slug: "amex-gold",
      color: "#c9a45c",
      before_cents: 0,
      after_cents: 31000,
      spend_before_cents: 0,
      spend_after_cents: 900000,
    },
  ],
  new_categories: [
    {
      category: { slug: "dining", name: "Dining" },
      spend_cents: 600000,
      before_cents: 12000,
      after_cents: 24000,
      gain_cents: 12000,
    },
  ],
  lost_categories: [],
  new_programs: [{ slug: "mr", name: "Membership Rewards" }],
  lost_programs: [],
  pooling_changes: [],
  reasons: ["Gold Card earns 4x at restaurants, where you spend $6,000 a year."],
  disclaimers: [],
};

const bodies = (calls: ApiCall[]) =>
  calls
    .filter((c) => c.method === "POST" && c.path === "/api/v1/recommendations/what-if")
    .map((c) => (c.options as { body: unknown }).body);

function routes() {
  return {
    "GET /api/v1/wallet/cards": { cards: [walletCard] },
    "GET /api/v1/catalog/cards": {
      cards: [catalogCard("amex-gold", "Gold Card", "American Express")],
    },
    "GET /api/v1/catalog/categories": categories,
    "GET /api/v1/household/members": { members: [household.members[0]] },
    "POST /api/v1/recommendations/what-if": response,
  };
}

describe("WhatIfScreen", () => {
  it("preselects ?add= and shows before vs. after with the reasons", async () => {
    const calls = mockApi(routes());
    await renderScreen({ "what-if": WhatIfScreen }, { initialUrl: "/what-if?add=amex-gold" });

    expect(await screen.findByLabelText("Take Gold Card out")).toBeTruthy();
    await waitFor(() => {
      expect(bodies(calls)[0]).toEqual({
        basis: "auto",
        usage_pct: 50,
        add_card_slugs: ["amex-gold"],
        remove_user_card_ids: [],
      });
    });
    expect(
      await screen.findByText("Gold Card earns 4x at restaurants, where you spend $6,000 a year."),
    ).toBeTruthy();
    expect(screen.getByLabelText(/^Net with credits: -\$195\.00/)).toBeTruthy();
    expect(screen.getByLabelText(/^Yearly rewards: now \$480\.00, what if \$610\.00/)).toBeTruthy();
    expect(screen.getByText("New program: Membership Rewards")).toBeTruthy();
  });

  it("takes a wallet card out and sends it as removed", async () => {
    const calls = mockApi(routes());
    await renderScreen({ "what-if": WhatIfScreen }, { initialUrl: "/what-if?add=amex-gold" });
    await fireEvent.press(await screen.findByLabelText("Double Cash, in your wallet"));
    await waitFor(() => {
      expect(bodies(calls)).toContainEqual({
        basis: "auto",
        usage_pct: 50,
        add_card_slugs: ["amex-gold"],
        remove_user_card_ids: ["uc1"],
      });
    });
    expect(screen.getByLabelText("Double Cash, taken out")).toBeTruthy();
  });

  it("explains the spending basis and can use only logged spending", async () => {
    const calls = mockApi({
      ...routes(),
      "POST /api/v1/recommendations/what-if": {
        ...response,
        spending_source: "blended",
        spending_basis: blendedBasis,
      },
    });
    await renderScreen({ "what-if": WhatIfScreen }, { initialUrl: "/what-if?add=amex-gold" });
    expect(
      await screen.findByText(
        "Based on 20 days of your spending plus typical U.S. household spending, until you've logged 90 days.",
      ),
    ).toBeTruthy();
    await fireEvent(screen.getByLabelText("Use only my spending"), "valueChange", true);
    await waitFor(() => {
      expect(bodies(calls)).toContainEqual({
        basis: "logged",
        usage_pct: 50,
        add_card_slugs: ["amex-gold"],
        remove_user_card_ids: [],
      });
    });
  });
});
