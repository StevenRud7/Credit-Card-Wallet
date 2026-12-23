import { fireEvent, screen, waitFor } from "expo-router/testing-library";
import { Alert } from "react-native";

import { CardHubScreen } from "@/features/cards/card-hub-screen";
import { discoverCard, oneMember, terms, walletCard } from "@/features/cards/fixtures";
import { mockApi, type Routes } from "@/test/api-mock";
import { renderScreen } from "@/test/render";

const Cards = () => null;
const routes = { "wallet/[id]": CardHubScreen, cards: Cards };

const base: Routes = {
  "GET /api/v1/wallet/cards": { cards: [walletCard(), discoverCard] },
  "GET /api/v1/household/members": oneMember,
  "GET /api/v1/wallet/cards/{user_card_id}/terms": terms(),
};

const offer = {
  min_spend_cents: 0,
  started_on: "2026-11-01",
  deadline_on: "2027-10-31",
  reward_points: null,
  reward_cents: null,
  program: null,
  source: "catalog" as const,
  match_multiplier: "1",
  match_days: 365,
};

const progress = {
  status: "on_track" as const,
  progress_cents: 0,
  remaining_cents: 0,
  met_on: null,
  days_left: 312,
  required_daily_cents: 0,
  required_monthly_cents: 0,
  average_daily_cents: 0,
  average_monthly_cents: 0,
  average_window_days: 0,
  card_daily_cents: 0,
  projected_cents: 0,
  projected_met_on: null,
  value_cents: 0,
  reasons: ["Your Cashback Match is paid after the first year."],
  match_ends_on: "2027-10-31",
  match_earned_cents: 1234,
  match_cents: 1234,
};

const findCall = (calls: { method: string; path: string }[], method: string, path: string) =>
  waitFor(() => {
    const call = calls.find((c) => c.method === method && c.path === path);
    expect(call).toBeTruthy();
    return call as { method: string; path: string; options: unknown };
  });

describe("CardHubScreen", () => {
  it("shows the card, what it earns with Apple Pay badges, and its details", async () => {
    mockApi(base);
    await renderScreen(routes, { initialUrl: "/wallet/c1" });
    expect(await screen.findByText("3%")).toBeTruthy();
    expect(screen.getByText("Apple")).toBeTruthy();
    expect(screen.getByText("Everything else")).toBeTruthy();
    expect(screen.getByText("Everything else without Apple Pay")).toBeTruthy();
    expect(screen.getByLabelText("2% on Everything else, with Apple Pay")).toBeTruthy();
    expect(screen.getByText(/Last verified Dec 22, 2026/)).toBeTruthy();
    expect(screen.getByText("Opened")).toBeTruthy();
    expect(screen.getByText(/Card terms change/)).toBeTruthy();
  });

  it("turns the Apple Pay switch off with a PATCH", async () => {
    const calls = mockApi({
      ...base,
      "PATCH /api/v1/wallet/cards/{user_card_id}": walletCard({ pays_with_apple_pay: false }),
    });
    await renderScreen(routes, { initialUrl: "/wallet/c1" });
    await fireEvent(
      await screen.findByLabelText("I pay with Apple Pay on this card"),
      "valueChange",
      false,
    );
    const call = await findCall(calls, "PATCH", "/api/v1/wallet/cards/{user_card_id}");
    expect(call.options).toEqual({
      params: { path: { user_card_id: "c1" } },
      body: { pays_with_apple_pay: false },
    });
  });

  it("marks the current rotating quarter activated", async () => {
    const calls = mockApi({
      ...base,
      "GET /api/v1/wallet/cards/{user_card_id}/terms": terms({ user_card_id: "c2" }),
      "PUT /api/v1/wallet/cards/{user_card_id}/activations/{year}/{quarter}": null,
    });
    await renderScreen(routes, { initialUrl: "/wallet/c2" });
    expect(await screen.findByText("Activate now")).toBeTruthy();
    // No Apple Pay-only rates on this card.
    expect(screen.queryByText("I pay with Apple Pay on this card")).toBeNull();
    await fireEvent(screen.getByLabelText(/^Activated This quarter/), "valueChange", true);
    const call = await findCall(
      calls,
      "PUT",
      "/api/v1/wallet/cards/{user_card_id}/activations/{year}/{quarter}",
    );
    expect(call.options).toEqual({
      params: { path: { user_card_id: "c2", year: 2026, quarter: 4 } },
    });
  });

  it("edits the details in a sheet and saves with the web's body", async () => {
    const calls = mockApi({
      ...base,
      "PATCH /api/v1/wallet/cards/{user_card_id}": walletCard({ nickname: "Daily" }),
    });
    await renderScreen(routes, { initialUrl: "/wallet/c1" });
    await fireEvent.press(await screen.findByRole("button", { name: "Edit" }));
    await fireEvent.changeText(await screen.findByLabelText("Nickname"), "Daily");
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));
    const call = await findCall(calls, "PATCH", "/api/v1/wallet/cards/{user_card_id}");
    expect(call.options).toEqual({
      params: { path: { user_card_id: "c1" } },
      body: {
        opened_on: "2026-01-05",
        status: "open",
        closed_on: null,
        nickname: "Daily",
        notes: null,
        member_id: "m1",
      },
    });
  });

  it("asks before removing the card, then deletes it", async () => {
    const alert = jest.spyOn(Alert, "alert");
    const calls = mockApi({ ...base, "DELETE /api/v1/wallet/cards/{user_card_id}": null });
    await renderScreen(routes, { initialUrl: "/wallet/c1" });
    await fireEvent.press(await screen.findByRole("button", { name: "Remove card…" }));
    expect(alert).toHaveBeenCalledWith(
      "Remove Apple Card?",
      expect.stringContaining("by mistake"),
      expect.any(Array),
    );
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    const buttons = alert.mock.calls[0]?.[2] ?? [];
    buttons.find((b) => b.style === "destructive")?.onPress?.();
    await findCall(calls, "DELETE", "/api/v1/wallet/cards/{user_card_id}");
  });

  it("opens the bonus tab from ?tab=bonus and shows a match-only offer without a spend meter", async () => {
    mockApi({
      ...base,
      "GET /api/v1/cards/{user_card_id}/signup-bonus": {
        card: { id: "c2", name: "Discover it Cash Back", nickname: null, color: "#f58220" },
        as_of: "2026-12-23",
        tracked: false,
        received_on: null,
        offer,
        catalog_offer: offer,
        progress,
      },
    });
    await renderScreen(routes, { initialUrl: "/wallet/c2?tab=bonus" });
    expect(await screen.findByText("Rewards match: $12.34 so far")).toBeTruthy();
    expect(screen.getByText("Match so far")).toBeTruthy();
    expect(screen.getByText("Oct 31, 2027")).toBeTruthy();
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.queryByText("Days left")).toBeNull();
    expect(screen.getByText("Track with my offer")).toBeTruthy();
  });

  it("marks a credit used from ?tab=credits", async () => {
    const credit = {
      key: "dining",
      name: "Dining credit",
      amount_cents: 1000,
      frequency: "monthly" as const,
      every_n_years: null,
      reset_basis: "calendar" as const,
      period_start: "2026-12-01",
      next_reset: "2027-01-01",
      used_cents: 250,
      left_cents: 750,
      locked: false,
      unlock_spend_cents: null,
      year_spend_cents: 0,
      reasons: [],
      history: [],
    };
    const response = {
      card: { id: "c1", name: "Apple Card", nickname: null, color: "#d4d6db" },
      as_of: "2026-12-23",
      credits: [credit],
    };
    const calls = mockApi({
      ...base,
      "GET /api/v1/cards/{user_card_id}/credits": response,
      "PUT /api/v1/cards/{user_card_id}/credits/{credit_key}/usage": response,
    });
    await renderScreen(routes, { initialUrl: "/wallet/c1?tab=credits" });
    expect(await screen.findByText("$2.50 used")).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: /Dining credit/ })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Used it all" }));
    const call = await findCall(
      calls,
      "PUT",
      "/api/v1/cards/{user_card_id}/credits/{credit_key}/usage",
    );
    expect(call.options).toEqual({
      params: { path: { user_card_id: "c1", credit_key: "dining" } },
      body: { used_cents: 1000, period_start: "2026-12-01" },
    });
  });

  it("shows the fee check verdict from ?tab=fee-check", async () => {
    const window = {
      start: "2025-12-23",
      end: "2026-12-22",
      rewards_cents: 20000,
      marginal_rewards_cents: 12000,
      credits_cents: 0,
      awards_cents: 0,
      fee_cents: 9500,
      simple_net_cents: 10500,
      net_cents: 2500,
    };
    mockApi({
      ...base,
      "GET /api/v1/cards/{user_card_id}/fee-check": {
        card: { id: "c1", name: "Apple Card", nickname: null, color: "#d4d6db" },
        as_of: "2026-12-23",
        next_fee_date: "2027-01-05",
        next_fee_cents: 9500,
        earns_its_fee: true,
        trailing_12_months: window,
        cardmember_year: window,
        downgrades: [],
        reasons: ["It added $120.00 beyond your other cards."],
      },
    });
    await renderScreen(routes, { initialUrl: "/wallet/c1?tab=fee-check" });
    expect(await screen.findByText("Earns its fee")).toBeTruthy();
    expect(screen.getByText("Next fee: $95.00 on Jan 5, 2027")).toBeTruthy();
    expect(screen.getByText("It added $120.00 beyond your other cards.")).toBeTruthy();
  });

  it("turns a catalog rule off from ?tab=terms", async () => {
    const calls = mockApi({
      ...base,
      "PUT /api/v1/wallet/cards/{user_card_id}/terms/hidden/{earn_rule_id}": terms(),
    });
    await renderScreen(routes, { initialUrl: "/wallet/c1?tab=terms" });
    expect(await screen.findByText("Only your copy changes")).toBeTruthy();
    await fireEvent(screen.getByLabelText("On my card: 3x at Apple"), "valueChange", false);
    const call = await findCall(
      calls,
      "PUT",
      "/api/v1/wallet/cards/{user_card_id}/terms/hidden/{earn_rule_id}",
    );
    expect(call.options).toEqual({
      params: { path: { user_card_id: "c1", earn_rule_id: "r1" } },
    });
  });

  it("swipes to remove your own rule, after confirming", async () => {
    const alert = jest.spyOn(Alert, "alert");
    const yours = terms({
      customized: true,
      your_rules: [
        {
          id: "y1",
          match_type: "category",
          category: { slug: "dining", name: "Dining" },
          merchant: null,
          multiplier: "4",
          cap: null,
          valid_from: null,
          valid_to: null,
          note: null,
        },
      ],
    });
    const calls = mockApi({
      ...base,
      "GET /api/v1/wallet/cards/{user_card_id}/terms": yours,
      "DELETE /api/v1/wallet/cards/{user_card_id}/terms/rules/{rule_id}": terms(),
    });
    await renderScreen(routes, { initialUrl: "/wallet/c1?tab=terms" });
    await fireEvent.press(await screen.findByRole("button", { name: "Remove 4x on Dining" }));
    const buttons = alert.mock.calls.at(-1)?.[2] ?? [];
    buttons.find((b) => b.style === "destructive")?.onPress?.();
    const call = await findCall(
      calls,
      "DELETE",
      "/api/v1/wallet/cards/{user_card_id}/terms/rules/{rule_id}",
    );
    expect(call.options).toEqual({ params: { path: { user_card_id: "c1", rule_id: "y1" } } });
  });
});
