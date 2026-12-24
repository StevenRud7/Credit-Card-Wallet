import { fireEvent, screen, waitFor } from "expo-router/testing-library";

import { CompareScreen } from "@/features/plan/compare-screen";
import { catalogCard, categories, household, member, plan } from "@/features/plan/fixtures";
import { mockApi, type ApiCall } from "@/test/api-mock";
import { renderScreen } from "@/test/render";

function fitResult(slug: string, name: string, yearly: number) {
  return {
    card: {
      slug,
      name,
      issuer: "Chase",
      network: "Visa",
      color: "#1f3a68",
      program: { slug: "ur", name: "Ultimate Rewards" },
      last_verified_on: "2026-12-01",
    },
    overlap_pct: "40",
    marginal_rewards_cents: yearly + 9500,
    annual_fee_cents: 9500,
    steady_state_net_cents: yearly,
    benefits_cents: 0,
    signup_bonus_cents: 75000,
    signup_bonus_reachable: true,
    first_year_fee_cents: 9500,
    first_year_extras_cents: 75000,
    first_year_net_cents: yearly + 75000,
    categories: [
      {
        category: { slug: "dining", name: "Dining" },
        spend_cents: 120000,
        won_cents: 120000,
        before_cents: 1200,
        after_cents: 3600,
        gain_cents: 2400,
        best_before: "Double Cash",
      },
    ],
    new_programs: [],
    pooling_unlocks: [],
    reasons: [`${name} earns 3x on dining, where you spend the most.`],
  };
}

const fitBodies = (calls: ApiCall[]) =>
  calls
    .filter((c) => c.method === "POST" && c.path === "/api/v1/recommendations/fit")
    .map((c) => (c.options as { body: unknown }).body);

describe("CompareScreen", () => {
  it("compares entered yearly spending and ranks by net yearly value", async () => {
    const calls = mockApi({
      "GET /api/v1/catalog/cards": {
        cards: [
          catalogCard("chase-sapphire-preferred", "Sapphire Preferred", "Chase"),
          catalogCard("chase-freedom-unlimited", "Freedom Unlimited", "Chase"),
        ],
      },
      "GET /api/v1/catalog/categories": categories,
      "GET /api/v1/wallet/cards": { cards: [] },
      "GET /api/v1/household/members": { members: [household.members[0]] },
      "GET /api/v1/planner": plan,
      "POST /api/v1/recommendations/fit": {
        as_of: "2026-12-23",
        period_start: "2025-12-23",
        period_end: "2026-12-23",
        member,
        spending_source: "profile",
        spend_cents: 120000,
        usage_pct: "50",
        results: [
          fitResult("chase-freedom-unlimited", "Freedom Unlimited", 1500),
          fitResult("chase-sapphire-preferred", "Sapphire Preferred", 4200),
        ],
        disclaimers: [],
      },
    });
    await renderScreen(
      { compare: CompareScreen },
      { initialUrl: "/compare?card=chase-sapphire-preferred,chase-freedom-unlimited" },
    );

    await fireEvent.press(await screen.findByText("A yearly budget I enter"));
    await fireEvent.changeText(await screen.findByLabelText("Dollars a year for Dining"), "1,200");

    await waitFor(() => {
      expect(fitBodies(calls)).toContainEqual({
        basis: "auto",
        usage_pct: 50,
        profile: { dining: 120000 },
        card_slugs: ["chase-sapphire-preferred", "chase-freedom-unlimited"],
      });
    });

    // Ranked by yearly net: Sapphire Preferred (+$42) before Freedom Unlimited (+$15).
    const first = await screen.findByLabelText(/^Number 1: Sapphire Preferred/);
    expect(first).toBeTruthy();
    expect(screen.getByLabelText(/^Number 2: Freedom Unlimited/)).toBeTruthy();
    expect(
      screen.getByText("Sapphire Preferred earns 3x on dining, where you spend the most."),
    ).toBeTruthy();
    expect(
      screen.getAllByText(/beats your current best card on \$1,200.00 of \$1,200.00/).length,
    ).toBe(2);
  });

  it("starts from the plan's suggestions", async () => {
    const calls = mockApi({
      "GET /api/v1/catalog/cards": { cards: [] },
      "GET /api/v1/catalog/categories": categories,
      "GET /api/v1/wallet/cards": { cards: [] },
      "GET /api/v1/household/members": { members: [household.members[0]] },
      "GET /api/v1/planner": plan,
      "POST /api/v1/recommendations/fit": new Response(null, { status: 500 }),
    });
    await renderScreen({ compare: CompareScreen }, { initialUrl: "/compare" });
    await waitFor(() => {
      expect(fitBodies(calls)).toContainEqual({
        basis: "auto",
        usage_pct: 50,
        card_slugs: ["chase-sapphire-preferred", "amex-gold"],
      });
    });
    expect(await screen.findByText("Couldn't load this")).toBeTruthy();
  });
});
