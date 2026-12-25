import { fireEvent, screen, waitFor } from "expo-router/testing-library";

import { CompareScreen } from "@/features/plan/compare-screen";
import {
  blendedBasis,
  catalogCard,
  categories,
  fitResponse,
  fitResult,
  household,
  plan,
} from "@/features/plan/fixtures";
import { mockApi, type ApiCall } from "@/test/api-mock";
import { renderScreen } from "@/test/render";

const fitBodies = (calls: ApiCall[]) =>
  calls
    .filter((c) => c.method === "POST" && c.path === "/api/v1/recommendations/fit")
    .map((c) => (c.options as { body: unknown }).body);

const Stub = () => null;

function routes(fit: unknown) {
  return {
    "GET /api/v1/catalog/cards": {
      cards: [
        catalogCard("chase-sapphire-preferred", "Sapphire Preferred", "Chase"),
        catalogCard("chase-freedom-unlimited", "Freedom Unlimited", "Chase"),
        catalogCard("amex-gold", "Gold Card", "American Express"),
      ],
    },
    "GET /api/v1/catalog/categories": categories,
    "GET /api/v1/wallet/cards": { cards: [] },
    "GET /api/v1/household/members": { members: [household.members[0]] },
    "GET /api/v1/planner": plan,
    "POST /api/v1/recommendations/fit": fit,
  };
}

describe("CompareScreen", () => {
  it("ranks cards and reports the top one against your cards, by name", async () => {
    const calls = mockApi(
      routes(
        fitResponse([
          fitResult("chase-freedom-unlimited", "Freedom Unlimited", -2000, {
            groceries: "1.5",
            dining: "1",
            travel: "1",
          }),
          fitResult("chase-sapphire-preferred", "Sapphire Preferred", 4200),
        ]),
      ),
    );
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

    // Ranked by yearly net: Sapphire Preferred (+$42) before Freedom Unlimited (-$20).
    expect(
      await screen.findByLabelText(/^Number 1: Sapphire Preferred.*shown below$/),
    ).toBeTruthy();
    expect(screen.getByLabelText(/^Number 2: Freedom Unlimited/)).toBeTruthy();

    // The hero: net a year and first year first.
    expect(
      screen.getByLabelText("Net a year: +$42.00. after the fee, over your cards"),
    ).toBeTruthy();
    expect(screen.getByLabelText(/^First year: \+\$792\.00/)).toBeTruthy();
    expect(screen.getAllByText(/Last verified/).length).toBeGreaterThan(0);

    // Verdict and highlights name your card.
    expect(screen.getAllByText("Adds value").length).toBe(2);
    expect(screen.getByText("Groceries: 5¢ per $1 vs 3¢ on your Blue Cash Everyday")).toBeTruthy();

    // Reward overlap independent of spending; spending overlap as "beats your best card".
    expect(
      screen.getByRole("progressbar", {
        name: "Reward overlap: 33% overlap. Earns more than your cards in 2 of 3 categories.",
      }),
    ).toBeTruthy();
    expect(
      screen.getByText("40% overlap. Beats your best card on 60% of your spending."),
    ).toBeTruthy();

    // Rate rows: this card vs your named card, the difference, spending and gain.
    expect(
      screen.getByLabelText(
        /^Groceries: Earns more\. This card 5¢ per dollar, 4x Ultimate Rewards\. Your Blue Cash Everyday, 3¢ per dollar\. Difference \+2¢ per dollar\. You spend \$6,000\.00 a year here: \+\$120\.00 a year\. This card: Up to \$25,000 a year\.$/,
      ),
    ).toBeTruthy();
    // Gains by category, on your spending by default.
    expect(
      screen.getByLabelText("Groceries: +$120.00 a year. 5¢ vs 3¢ on your Blue Cash Everyday"),
    ).toBeTruthy();
    expect(
      screen.getByText("Sapphire Preferred earns 3x on dining, where you spend the most."),
    ).toBeTruthy();

    // Tap the second card to see its report.
    await fireEvent.press(screen.getByLabelText(/^Number 2: Freedom Unlimited/));
    expect(await screen.findByLabelText(/^Number 2: Freedom Unlimited.*shown below$/)).toBeTruthy();
    expect(screen.getAllByText("First year only").length).toBe(2);
    expect(screen.getByText("Your cards already match or beat it in every category.")).toBeTruthy();
  });

  it("says when there's no spending instead of showing 100% overlap", async () => {
    mockApi(
      routes(
        fitResponse([
          fitResult("amex-gold", "Gold Card", -9500, undefined, {
            groceries: 0,
            dining: 0,
            travel: 0,
          }),
        ]),
      ),
    );
    await renderScreen({ compare: CompareScreen }, { initialUrl: "/compare?card=amex-gold" });
    expect(await screen.findByText("No spending to compare yet")).toBeTruthy();
    expect(screen.getByText("No spending")).toBeTruthy();
    expect(screen.getByText(/^No spending logged yet, so there's nothing to overlap/)).toBeTruthy();
    expect(screen.queryByRole("progressbar", { name: /^Spending overlap/ })).toBeNull();
    // Gains fall back to the rate differences.
    expect(
      screen.getByLabelText("Groceries: +2¢ per $1. 5¢ vs 3¢ on your Blue Cash Everyday"),
    ).toBeTruthy();
  });

  it("explains blended spending and can use only logged spending", async () => {
    const calls = mockApi(
      routes(fitResponse([fitResult("amex-gold", "Gold Card", 4000)], blendedBasis)),
    );
    await renderScreen({ compare: CompareScreen }, { initialUrl: "/compare?card=amex-gold" });
    expect(
      await screen.findByText(
        "Based on 20 days of your spending plus typical U.S. household spending, until you've logged 90 days.",
      ),
    ).toBeTruthy();
    await fireEvent(screen.getByLabelText("Use only my spending"), "valueChange", true);
    await waitFor(() => {
      expect(fitBodies(calls)).toContainEqual({
        basis: "logged",
        usage_pct: 50,
        card_slugs: ["amex-gold"],
      });
    });
  });

  it("opens two-card compare with another card", async () => {
    mockApi(routes(fitResponse([fitResult("amex-gold", "Gold Card", 4000)])));
    await renderScreen(
      { compare: CompareScreen, "card/[slug]": Stub },
      { initialUrl: "/compare?card=amex-gold" },
    );
    await fireEvent.press(
      await screen.findByRole("button", { name: /^Compare with another card/ }),
    );
    await fireEvent.changeText(screen.getByLabelText("Compare Gold Card with"), "sapphire");
    await fireEvent.press(screen.getByRole("button", { name: /^Sapphire Preferred, Chase/ }));
    expect(screen).toHavePathname("/compare");
    expect(screen).toHaveSearchParams({ card: "amex-gold", vs: "chase-sapphire-preferred" });
  });

  it("starts from the plan's suggestions", async () => {
    const calls = mockApi(routes(new Response(null, { status: 500 })));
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

describe("Two-card compare", () => {
  it("puts two cards head to head against your cards from one request", async () => {
    const calls = mockApi(
      routes(
        fitResponse([
          fitResult("chase-sapphire-preferred", "Sapphire Preferred", 4200),
          fitResult("amex-gold", "Gold Card", 1000, { groceries: "5", dining: "5", travel: "0.5" }),
        ]),
      ),
    );
    await renderScreen(
      { compare: CompareScreen },
      { initialUrl: "/compare?card=chase-sapphire-preferred&vs=amex-gold" },
    );
    await waitFor(() => {
      expect(fitBodies(calls)).toContainEqual({
        basis: "auto",
        usage_pct: 50,
        card_slugs: ["chase-sapphire-preferred", "amex-gold"],
      });
    });
    expect(
      await screen.findByText(
        "Sapphire Preferred adds $32.00 a year more than Gold Card for your spending, after fees.",
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Sapphire Preferred earns more in 0 categories, Gold Card in 1 category, they tie in 1 category, your cards match or beat both in 1 category.",
      ),
    ).toBeTruthy();
    expect(
      screen.getByLabelText(/^Card A: Sapphire Preferred, Chase\. \+\$42\.00 a year/),
    ).toBeTruthy();
    expect(
      screen.getByLabelText(
        "Dining: Sapphire Preferred 3¢, Gold Card 5¢, your Blue Cash Everyday 1¢. Gold Card earns the most. You spend $1,200.00 a year here.",
      ),
    ).toBeTruthy();
    expect(
      screen.getByLabelText(
        "Travel: Sapphire Preferred 1¢, Gold Card 0.5¢, your Blue Cash Everyday 1¢. Your Blue Cash Everyday matches or beats both.",
      ),
    ).toBeTruthy();
    expect(screen.getByText(/^Card B: where Gold Card beats your cards/)).toBeTruthy();
    expect(screen.getByText("Dining: 5¢ per $1 vs 1¢ on your Blue Cash Everyday")).toBeTruthy();
  });

  it("asks for a second card when both are the same", async () => {
    mockApi(routes(fitResponse([])));
    await renderScreen(
      { compare: CompareScreen },
      { initialUrl: "/compare?card=amex-gold&vs=amex-gold" },
    );
    expect(await screen.findByText("Pick two different cards")).toBeTruthy();
  });

  it("opens empty from the Two cards tile and asks for both", async () => {
    mockApi(routes(fitResponse([])));
    await renderScreen({ compare: CompareScreen }, { initialUrl: "/compare?mode=two" });
    expect(await screen.findByText("Pick two cards")).toBeTruthy();
    expect(screen.getByText("Choose the first card")).toBeTruthy();
  });
});
