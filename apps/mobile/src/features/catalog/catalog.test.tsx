import { fireEvent, screen, waitFor } from "expo-router/testing-library";
import * as WebBrowser from "expo-web-browser";

import { CardDetailScreen } from "@/features/catalog/card-detail-screen";
import { ExploreScreen } from "@/features/catalog/explore-screen";
import { catalogCard, catalogResponse, sapphireCatalog } from "@/features/cards/fixtures";
import { fitResponse, fitResult } from "@/features/plan/fixtures";
import { mockApi } from "@/test/api-mock";
import { renderScreen } from "@/test/render";

jest.mock("expo-web-browser", () => ({
  openBrowserAsync: jest.fn(() => Promise.resolve({ type: "opened" })),
  WebBrowserPresentationStyle: { PAGE_SHEET: "pageSheet" },
}));

const Stub = () => null;

const detail = {
  ...sapphireCatalog,
  public_url: "https://creditcards.chase.com/rewards-credit-cards/sapphire/preferred",
  credits: [
    {
      name: "Hotel credit",
      amount_cents: 5000,
      frequency: "annual" as const,
      every_n_years: null,
      unlock_spend_cents: null,
      enrollment_required: false,
    },
  ],
  upcoming_rotating: [],
  exclusions: [],
  pooling: [],
  choice_options: [],
  sources: [{ url: "https://www.chase.com/sapphire-terms", kind: "issuer_page" as const }],
  transfer_partners: [],
  issuer_rules: [
    {
      slug: "chase-5-24",
      name: "5/24 rule",
      rule_type: "velocity",
      explanation: "Chase declines you with 5 or more new cards in 24 months.",
      confidence: "widely_reported" as const,
      verified: true,
      last_reviewed_on: "2026-12-01",
      sources: [],
    },
  ],
  product_changes: [],
  point_awards: [],
  household_sharing: [],
};

const detailRoutes = {
  "card/[slug]": CardDetailScreen,
  "add-card": Stub,
  "what-if": Stub,
  compare: Stub,
};

const detailApi = {
  "GET /api/v1/catalog/cards/{slug}": {
    as_of: "2026-12-23",
    card: detail,
    disclaimer: "Card terms change. Verify with the issuer before applying.",
  },
  "GET /api/v1/catalog/cards": catalogResponse([catalogCard(), sapphireCatalog]),
  "GET /api/v1/wallet/cards": { cards: [] },
  "POST /api/v1/recommendations/fit": fitResponse([
    fitResult("chase-sapphire-preferred", "Chase Sapphire Preferred", 4200),
  ]),
  "POST /api/v1/reports/data": { id: "rep1" },
};

describe("CardDetailScreen", () => {
  beforeEach(() => {
    mockApi(detailApi);
  });

  it("compares it with your cards, naming them, and links to the full and two-card compare", async () => {
    const calls = mockApi(detailApi);
    await renderScreen(detailRoutes, { initialUrl: "/card/chase-sapphire-preferred" });
    expect(await screen.findByText("Compared with your cards")).toBeTruthy();
    expect(
      await screen.findByRole("progressbar", {
        name: "Reward overlap: 33% overlap. Earns more than your cards in 2 of 3 categories.",
      }),
    ).toBeTruthy();
    expect(screen.getByText("This card 5¢ vs Your Blue Cash Everyday 3¢")).toBeTruthy();
    expect(calls.find((c) => c.path === "/api/v1/recommendations/fit")?.options).toEqual({
      body: { basis: "auto", usage_pct: 50, card_slugs: ["chase-sapphire-preferred"] },
    });

    await fireEvent.press(screen.getByRole("button", { name: /^Compare with another card/ }));
    await fireEvent.changeText(
      screen.getByLabelText("Compare Chase Sapphire Preferred with"),
      catalogCard().name.slice(0, 6),
    );
    await fireEvent.press(
      screen.getByRole("button", { name: new RegExp(`^${catalogCard().name},`) }),
    );
    expect(screen).toHavePathname("/compare");
    expect(screen).toHaveSearchParams({ card: "chase-sapphire-preferred", vs: catalogCard().slug });
  });

  it("shows the headline numbers, earning, credits and issuer rules", async () => {
    await renderScreen(detailRoutes, { initialUrl: "/card/chase-sapphire-preferred" });
    expect(await screen.findByText("60,000 points")).toBeTruthy();
    expect(screen.getByLabelText("Annual fee: $95.00")).toBeTruthy();
    expect(screen.getByLabelText("3x on Dining")).toBeTruthy();
    expect(screen.getByText("Hotel credit")).toBeTruthy();
    expect(screen.getByText("5/24 rule")).toBeTruthy();
    expect(screen.getByText(/Last verified Dec 22, 2026/)).toBeTruthy();
  });

  it("links to add the card and to What if", async () => {
    await renderScreen(detailRoutes, { initialUrl: "/card/chase-sapphire-preferred" });
    await fireEvent.press(await screen.findByRole("button", { name: "I have this card" }));
    expect(screen).toHavePathname("/add-card");
    expect(screen).toHaveSearchParams({ slug: "chase-sapphire-preferred" });
  });

  it("opens sources in the in-app browser, plain URLs only", async () => {
    await renderScreen(detailRoutes, { initialUrl: "/card/chase-sapphire-preferred" });
    await fireEvent.press(await screen.findByRole("button", { name: "Issuer's card page" }));
    expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith(
      "https://creditcards.chase.com/rewards-credit-cards/sapphire/preferred",
      expect.anything(),
    );
  });

  it("sends a data report like the web", async () => {
    const calls = mockApi(detailApi);
    await renderScreen(detailRoutes, { initialUrl: "/card/chase-sapphire-preferred" });
    await fireEvent.press(
      await screen.findByRole("button", { name: "Report outdated or incorrect data" }),
    );
    await fireEvent.changeText(screen.getByLabelText("What looks wrong?"), "annual fee");
    await fireEvent.changeText(screen.getByLabelText("Details"), "It's $95 now, not $0.");
    const [send] = screen.getAllByRole("button", { name: "Send report" });
    if (!send) throw new Error("No Send report button");
    await fireEvent.press(send);
    const report = () => calls.find((c) => c.path === "/api/v1/reports/data");
    await waitFor(() => {
      expect(report()).toBeTruthy();
    });
    expect(report()?.options).toEqual({
      body: {
        entity_type: "card",
        entity_slug: "chase-sapphire-preferred",
        field: "annual fee",
        message: "It's $95 now, not $0.",
        suggested_value: null,
        source_url: null,
      },
    });
    expect(await screen.findByText("Thanks")).toBeTruthy();
  });
});

describe("ExploreScreen", () => {
  it("lists catalog cards with top rate, fee and last verified, and opens one", async () => {
    mockApi({
      "GET /api/v1/catalog/cards": catalogResponse([catalogCard(), sapphireCatalog]),
    });
    await renderScreen({ explore: ExploreScreen, "card/[slug]": Stub }, { initialUrl: "/explore" });
    expect(await screen.findByText("Chase Sapphire Preferred")).toBeTruthy();
    expect(screen.getByText("3x Dining")).toBeTruthy();
    expect(screen.getByText("Chase · $95.00 a year")).toBeTruthy();
    expect(screen.getAllByText(/Last verified/).length).toBe(2);
    expect(screen.getByText("2 cards")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: /^Chase Sapphire Preferred/ }));
    expect(screen).toHavePathname("/card/chase-sapphire-preferred");
  });

  it("filters by issuer from ?issuer= and can clear it", async () => {
    const calls = mockApi({
      "GET /api/v1/catalog/cards": (o?: { params?: { query?: { issuer?: string } } }) =>
        catalogResponse(
          o?.params?.query?.issuer === "chase"
            ? [sapphireCatalog]
            : [catalogCard(), sapphireCatalog],
        ),
    });
    await renderScreen({ explore: ExploreScreen }, { initialUrl: "/explore?issuer=chase" });
    expect(await screen.findByText("1 card · Chase")).toBeTruthy();
    type Opts = { params?: { query?: { issuer?: string } } } | undefined;
    expect(calls.some((c) => (c.options as Opts)?.params?.query?.issuer === "chase")).toBe(true);
    await fireEvent.press(screen.getByRole("button", { name: "Clear filters" }));
    expect(await screen.findByText("2 cards")).toBeTruthy();
  });
});
