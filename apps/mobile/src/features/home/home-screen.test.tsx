import { screen, waitFor } from "expo-router/testing-library";

import { HomeScreen } from "@/features/home/home-screen";
import { mockApi } from "@/test/api-mock";
import { renderScreen } from "@/test/render";

const card = {
  id: "c1",
  card: {
    slug: "apple-card",
    name: "Apple Card",
    issuer: "Goldman Sachs Bank USA",
    network: "Mastercard",
    color: "#d4d6db",
    program: { slug: "cash", name: "Cash back", kind: "cash", default_cpp: "1" },
    annual_fee_cents: 0,
    last_verified_on: "2026-12-22",
  },
  member: { id: "m1", name: "You" },
  opened_on: "2026-01-05",
  closed_on: null,
  status: "open",
  nickname: null,
  notes: null,
  counts_toward_524: true,
  pays_with_apple_pay: true,
  apple_pay_rules: true,
  rotating: [],
  choice: null,
  customized: false,
};

const figures = (earned: number, missed: number) => ({
  spend_cents: 40000,
  earned_cents: earned,
  optimal_cents: earned + missed,
  missed_cents: missed,
  transaction_count: 4,
});

describe("HomeScreen", () => {
  it("walks a new user through getting started", async () => {
    mockApi({
      "GET /api/v1/wallet/cards": { cards: [] },
      "GET /api/v1/transactions": { items: [], total_count: 0 },
      "GET /api/v1/planner/profile": { saved: false },
      "GET /api/v1/planner/applications": { applications: [] },
    });
    await renderScreen({ index: HomeScreen });
    expect(await screen.findByText("Get started")).toBeTruthy();
    expect(screen.getByText("Add your cards")).toBeTruthy();
    expect(screen.getByText(/0 of 4 done/)).toBeTruthy();
  });

  it("shows earned and missed totals once there is spending", async () => {
    mockApi({
      "GET /api/v1/wallet/cards": { cards: [card] },
      "GET /api/v1/transactions": { items: [], total_count: 12 },
      "GET /api/v1/credits": { as_of: "2026-12-23", items: [], left_soon_cents: 0 },
      "GET /api/v1/rewards/coverage": {
        as_of: "2026-12-23",
        period_start: "2026-06-01",
        period_end: "2026-12-23",
        member: { id: "m1", name: "You" },
        overlap_tolerance: "0",
        gap_threshold: "0",
        cards: [],
        categories: [],
        top: [],
        overlaps: [],
        gaps: [],
        redundant: [],
        reasons: [],
        disclaimers: [],
      },
      "GET /api/v1/rewards/summary": {
        date_from: "2026-07-01",
        date_to: "2026-12-23",
        group_by: "month",
        totals: figures(1234, 300),
        unknown_card_count: 0,
        groups: [{ key: "2026-12", label: "Dec 2026", color: null, ...figures(1234, 300) }],
        unused_credits_cents: 0,
      },
      "GET /api/v1/rewards/missed": {
        date_from: "",
        date_to: "",
        total_missed_cents: 0,
        missed_count: 0,
        items: [],
      },
    });
    await renderScreen({ index: HomeScreen });
    expect(await screen.findByText("$12.34")).toBeTruthy();
    expect(screen.getByText("$3.00")).toBeTruthy();
    expect(screen.getByText("Earned vs. missed")).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByText(/Not financial advice/)).toBeTruthy();
    });
  });
});
