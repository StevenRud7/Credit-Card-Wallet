import type { components } from "@rp/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CardCompareSummary } from "@/components/card-compare-summary";
import { BasisNote } from "@/components/compare-parts";
import { FitResultView, FitView } from "@/components/fit-view";
import { api } from "@/lib/api";
import { ME_QUERY_KEY, type Me } from "@/lib/auth";
import { HOUSEHOLD_KEY } from "@rp/shared/planner";

type FitResult = components["schemas"]["FitResult"];
type FitResponse = components["schemas"]["FitResponse"];
type CategoryRate = components["schemas"]["CategoryRate"];
type Basis = components["schemas"]["SpendingBasisOut"];

const nav = vi.hoisted(() => ({ params: new URLSearchParams(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/next",
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
  useSearchParams: () => nav.params,
}));

function rateCard(cents: string, name: string, reasons: string[] = []) {
  return {
    user_card_id: name.startsWith("Your") ? "uc1" : null,
    name: name.replace(/^Your /, ""),
    program: { slug: "cash", name: "Cash" },
    cents_per_dollar: cents,
    multiplier: cents,
    kind: "category" as const,
    reasons,
  };
}

function rate(
  slug: string,
  name: string,
  cand: string,
  mine: string | null,
  spend = 0,
  gain = 0,
  candName = "Candidate",
): CategoryRate {
  const edge = Number(cand) - (mine === null ? 0 : Number(mine));
  return {
    category: { slug, name },
    spend_cents: spend,
    candidate: rateCard(cand, candName, slug === "groceries" ? ["up to $6,000 a year"] : []),
    your_best: mine === null ? null : rateCard(mine, "Your Citi Double Cash"),
    edge_cents_per_dollar: String(edge),
    verdict: edge > 0.05 ? "better" : edge < -0.05 ? "worse" : "same",
    gain_cents: gain,
  };
}

function fitResult(
  slug: string,
  name: string,
  rates: CategoryRate[],
  opts: { net?: number; first?: number; spend?: number; won?: number } = {},
): FitResult {
  const better = rates.filter((r) => r.verdict === "better").length;
  const same = rates.filter((r) => r.verdict === "same").length;
  const spend = opts.spend ?? 0;
  return {
    card: {
      slug,
      name,
      issuer: "Example Bank",
      network: "Visa",
      color: "#1e4fa3",
      program: { slug: "cash", name: "Cash" },
      last_verified_on: "2026-12-01",
    },
    overlap_pct: "60",
    marginal_rewards_cents: 24000,
    annual_fee_cents: 9500,
    steady_state_net_cents: opts.net ?? 14500,
    benefits_cents: 0,
    signup_bonus_cents: 20000,
    signup_bonus_reachable: true,
    first_year_fee_cents: 0,
    first_year_extras_cents: 20000,
    first_year_net_cents: opts.first ?? 44000,
    categories:
      spend > 0
        ? [
            {
              category: { slug: "groceries", name: "Groceries" },
              spend_cents: spend,
              won_cents: opts.won ?? 0,
              before_cents: 0,
              after_cents: 0,
              gain_cents: 0,
              best_before: "Citi Double Cash",
            },
          ]
        : [],
    new_programs: [],
    pooling_unlocks: [],
    reasons: ["Earns 6% at U.S. supermarkets."],
    rates,
    rate_overlap: { better, same, worse: rates.length - better - same, overlap_pct: "50" },
    highlights: [],
  };
}

const basis = (source: Basis["source"]): Basis => ({
  source,
  logged_days: 10,
  logged_weight_pct: "11",
  full_confidence_days: 90,
  typical_source:
    source === "blended" || source === "typical" ? "U.S. BLS Consumer Expenditure Surveys" : null,
});

function response(results: FitResult[], source: Basis["source"] = "blended"): FitResponse {
  return {
    as_of: "2026-12-24",
    period_start: "2025-12-24",
    period_end: "2026-12-24",
    member: { id: "m1", name: "Ada" },
    spending_source: source,
    spending_basis: basis(source),
    spend_cents: 1000000,
    usage_pct: "50",
    results,
    disclaimers: [
      "Not financial advice.",
      "Card terms change. Verify with the issuer before applying.",
    ],
  };
}

const rates = [
  rate("groceries", "Groceries", "6", "1.5", 600000, 27000),
  rate("dining", "Dining", "1", "3", 200000, -2000),
  rate("gas", "Gas", "3", "2"),
  rate("travel", "Travel", "1.5", "1.5", 100000, 0),
  rate("drugstores", "Drugstores", "1", "2"),
  rate("streaming", "Streaming", "1", "1.5"),
  rate("transit", "Transit", "1", "2"),
  rate("hotels", "Hotels", "1", "2"),
];

function client(me?: Me | null) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  if (me !== undefined) qc.setQueryData(ME_QUERY_KEY, me);
  qc.setQueryData(["wallet", "cards"], { cards: [] });
  qc.setQueryData(["catalog", "cards", { sort: "name" }], { cards: [] });
  qc.setQueryData(["catalog", "categories"], []);
  qc.setQueryData(HOUSEHOLD_KEY, { members: [] });
  return qc;
}

function wrap(node: ReactNode, qc = client()) {
  return render(<QueryClientProvider client={qc}>{node}</QueryClientProvider>);
}

function mockFit(data: FitResponse) {
  return vi.spyOn(api, "POST").mockResolvedValue({
    data,
    error: undefined,
    response: new Response(),
  });
}

beforeEach(() => {
  nav.params = new URLSearchParams();
  nav.replace.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("FitResultView", () => {
  it("leads with the verdict and where it earns more, naming your card", () => {
    wrap(<FitResultView result={fitResult("gold", "Gold", rates)} source="transactions" />);
    const verdict = screen.getByRole("region", { name: "Verdict" });
    expect(verdict).toHaveTextContent("Worth adding: +$145.00 a year after the fee");
    expect(verdict).toHaveTextContent("Groceries: 6¢ per $1 vs 1.5¢ on your Citi Double Cash");
  });

  it("shows both overlap measures, and says when there's no spending instead of 100%", () => {
    wrap(<FitResultView result={fitResult("gold", "Gold", rates)} source="transactions" />);
    expect(
      screen.getByText("Your cards already match or beat it in 6 of 8 categories."),
    ).toBeInTheDocument();
    expect(screen.getByText("No spending to compare yet.")).toBeInTheDocument();
    expect(screen.queryByText("100%")).toBeNull();
  });

  it("measures spending overlap on the spending used", () => {
    wrap(
      <FitResultView
        result={fitResult("gold", "Gold", rates, { spend: 300000, won: 120000 })}
        source="transactions"
      />,
    );
    expect(
      screen.getByText("It beats your best card on 40% of your spending ($1,200.00 of $3,000.00)."),
    ).toBeInTheDocument();
  });

  it("filters the rate table and offers to show every category", () => {
    wrap(<FitResultView result={fitResult("gold", "Gold", rates)} source="transactions" />);
    const list = screen.getByRole("list", { name: "Rates by category" });
    // Default: what's better (groceries, gas) plus top spending (dining, travel).
    expect(within(list).getAllByRole("listitem")).toHaveLength(4);
    expect(list).toHaveTextContent("on your Citi Double Cash");
    expect(list).toHaveTextContent("up to $6,000 a year");
    fireEvent.click(screen.getByRole("button", { name: "Show all 8 categories" }));
    expect(within(list).getAllByRole("listitem")).toHaveLength(8);
    fireEvent.click(screen.getByRole("button", { name: /^Earns less/ }));
    expect(within(list).getAllByRole("listitem")).toHaveLength(5);
  });

  it("charts gains on spending by default, and by rate on request", () => {
    wrap(<FitResultView result={fitResult("gold", "Gold", rates)} source="transactions" />);
    const gains = screen.getByRole("list", { name: "Gains by category" });
    expect(gains).toHaveTextContent(
      "Groceries: +$270.00 a year. 6¢ vs 1.5¢ on your Citi Double Cash.",
    );
    fireEvent.click(screen.getByRole("button", { name: "By rate (¢ per $1)" }));
    expect(screen.getByRole("list", { name: "Gains by category" })).toHaveTextContent(
      "Groceries: +4.5¢ per $1",
    );
  });

  it("defaults the chart to rates when nothing changes on the spending", () => {
    const flat = rates.map((r) => ({ ...r, gain_cents: 0 }));
    wrap(<FitResultView result={fitResult("gold", "Gold", flat)} source="typical" />);
    expect(screen.getByRole("button", { name: "By rate (¢ per $1)" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});

describe("BasisNote", () => {
  it("explains typical spending and offers only my spending", () => {
    const onChoose = vi.fn();
    wrap(<BasisNote basis={basis("blended")} onChoose={onChoose} />);
    expect(screen.getByText(/U.S. Bureau of Labor Statistics/)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Use only my spending"));
    expect(onChoose).toHaveBeenCalledWith("logged");
  });

  it("has no toggle when the values use only your spending", () => {
    wrap(<BasisNote basis={basis("transactions")} onChoose={vi.fn()} />);
    expect(screen.getByText("Based on your last 12 months of spending.")).toBeInTheDocument();
    expect(screen.queryByLabelText("Use only my spending")).toBeNull();
  });
});

describe("FitView", () => {
  it("compares one card and links to compare it with another", async () => {
    nav.params = new URLSearchParams("tab=compare&card=gold");
    const post = mockFit(response([fitResult("gold", "Gold", rates)]));
    wrap(<FitView />);
    expect(
      await screen.findByText("Worth adding: +$145.00 a year after the fee"),
    ).toBeInTheDocument();
    expect(post).toHaveBeenCalledWith("/api/v1/recommendations/fit", {
      body: { basis: "auto", usage_pct: 50, card_slugs: ["gold"] },
    });
    expect(screen.getByRole("link", { name: "Compare with another card" })).toHaveAttribute(
      "href",
      "/next?tab=compare&card=gold&vs=",
    );
    expect(screen.getByText(/Last verified/)).toBeInTheDocument();
  });

  it("sends basis logged after Use only my spending", async () => {
    nav.params = new URLSearchParams("tab=compare&card=gold");
    const post = mockFit(response([fitResult("gold", "Gold", rates)]));
    wrap(<FitView />);
    fireEvent.click(await screen.findByLabelText("Use only my spending"));
    await waitFor(
      () => {
        expect(post).toHaveBeenLastCalledWith("/api/v1/recommendations/fit", {
          body: { basis: "logged", usage_pct: 50, card_slugs: ["gold"] },
        });
      },
      { timeout: 2000 },
    );
  });

  it("switches to two cards head to head through the URL", () => {
    nav.params = new URLSearchParams("tab=compare&card=gold");
    mockFit(response([fitResult("gold", "Gold", rates)]));
    wrap(<FitView />);
    fireEvent.click(screen.getByRole("button", { name: "Two cards head to head" }));
    expect(nav.replace).toHaveBeenCalledWith("/next?tab=compare&card=gold&vs=", {
      scroll: false,
    });
  });

  it("asks for a second card before comparing two", () => {
    nav.params = new URLSearchParams("tab=compare&card=gold&vs=");
    const post = mockFit(response([]));
    wrap(<FitView />);
    expect(screen.getByText("Pick two cards to compare")).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it("compares two cards in one request, with win counts and your card named", async () => {
    nav.params = new URLSearchParams("tab=compare&card=gold&vs=blue");
    const a = fitResult("gold", "Gold", [
      rate("groceries", "Groceries", "6", "1.5", 600000, 27000, "Gold"),
      rate("dining", "Dining", "1", "3", 0, 0, "Gold"),
      rate("gas", "Gas", "2", "2", 0, 0, "Gold"),
    ]);
    const b = fitResult(
      "blue",
      "Blue",
      [
        rate("groceries", "Groceries", "3", "1.5", 600000, 9000, "Blue"),
        rate("dining", "Dining", "1", "3", 0, 0, "Blue"),
        rate("gas", "Gas", "3", "2", 0, 0, "Blue"),
      ],
      { net: 4500 },
    );
    const post = mockFit(response([a, b]));
    wrap(<FitView />);
    expect(
      await screen.findByText(
        "Gold adds $100.00 a year more than Blue for your spending, after fees.",
      ),
    ).toBeInTheDocument();
    expect(post).toHaveBeenCalledWith("/api/v1/recommendations/fit", {
      body: { basis: "auto", usage_pct: 50, card_slugs: ["gold", "blue"] },
    });
    expect(
      screen.getByText(
        "Gold earns more in 1 category, Blue in 1, your cards match or beat both in 1.",
      ),
    ).toBeInTheDocument();
    const rows = screen.getByRole("list", { name: "Categories head to head" });
    expect(rows).toHaveTextContent("Your Citi Double Cash");
    expect(rows).toHaveTextContent("+$270.00 a year");
    expect(screen.getByText("Gold vs your cards")).toBeInTheDocument();
    expect(screen.getAllByText(/Last verified/)).toHaveLength(2);
  });
});

describe("CardCompareSummary", () => {
  it("shows reward overlap and the top rate differences, naming your card", async () => {
    const qc = client({ id: "u1" } as Me);
    mockFit(response([fitResult("gold", "Gold", rates)], "typical"));
    await act(async () => {
      wrap(<CardCompareSummary slug="gold" />, qc);
      await Promise.resolve();
    });
    expect(
      await screen.findByText("Your cards already match or beat it in 6 of 8 categories."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Groceries: 6¢ per $1 vs 1.5¢ on your Citi Double Cash"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Dining: 1¢ per $1 vs 3¢ on your Citi Double Cash"),
    ).toBeInTheDocument();
  });

  it("stays hidden when signed out", () => {
    const post = mockFit(response([]));
    const { container } = wrap(<CardCompareSummary slug="gold" />, client(null));
    expect(container).toBeEmptyDOMElement();
    expect(post).not.toHaveBeenCalled();
  });
});
