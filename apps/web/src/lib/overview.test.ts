import type { components } from "@rp/api-client";
import { describe, expect, it } from "vitest";

import {
  activationAlerts,
  bonusAlerts,
  bonusCandidates,
  cardPicks,
  creditAlerts,
  isEstablished,
  onboardingSteps,
  sortAlerts,
  type Alert,
} from "@/lib/overview";

type WalletCard = components["schemas"]["WalletCard"];
type Coverage = components["schemas"]["CoverageResponse"];
type CategoryCoverage = components["schemas"]["CategoryCoverage"];
type CreditItem = components["schemas"]["CreditOverviewItem"];
type Bonus = components["schemas"]["SignupBonusResponse"];

function walletCard(over: Partial<WalletCard> = {}): WalletCard {
  return {
    id: "c1",
    card: {
      slug: "freedom-flex",
      name: "Freedom Flex",
      issuer: "Chase",
      network: "Mastercard",
      color: "#123456",
      program: { slug: "ur", name: "Ultimate Rewards", kind: "points", default_cpp: "1.5" },
      annual_fee_cents: 0,
      last_verified_on: "2026-12-01",
    },
    member: { id: "m1", name: "You" },
    opened_on: "2026-06-01",
    closed_on: null,
    status: "open",
    nickname: null,
    notes: null,
    counts_toward_524: true,
    pays_with_apple_pay: true,
    apple_pay_rules: false,
    rotating: [],
    choice: null,
    customized: false,
    ...over,
  };
}

const facts = { cardCount: 0, transactionCount: 0, coverageReady: false, planStarted: false };

describe("onboardingSteps", () => {
  it("starts with nothing done and links each step", () => {
    const steps = onboardingSteps(facts);
    expect(steps.map((s) => s.done)).toEqual([false, false, false, false]);
    expect(steps.map((s) => s.href)).toEqual(["/wallet?add=1", "/spending", "/coverage", "/next"]);
  });

  it("marks each step from real data", () => {
    const steps = onboardingSteps({ ...facts, cardCount: 2, transactionCount: 0 });
    expect(steps.map((s) => s.done)).toEqual([true, false, false, false]);
    const all = onboardingSteps({
      cardCount: 2,
      transactionCount: 5,
      coverageReady: true,
      planStarted: true,
    });
    expect(all.every((s) => s.done)).toBe(true);
  });

  it("needs cards before coverage counts as seen", () => {
    const steps = onboardingSteps({ ...facts, coverageReady: true });
    expect(steps.find((s) => s.id === "coverage")?.done).toBe(false);
  });

  it("treats cards plus spending as an established user", () => {
    expect(isEstablished({ cardCount: 1, transactionCount: 0 })).toBe(false);
    expect(isEstablished({ cardCount: 0, transactionCount: 3 })).toBe(false);
    expect(isEstablished({ cardCount: 1, transactionCount: 3 })).toBe(true);
  });
});

function category(slug: string, over: Partial<CategoryCoverage> = {}): CategoryCoverage {
  return {
    category: { slug, name: slug.toUpperCase() },
    spend_cents: 0,
    cards: [
      {
        user_card_id: "c1",
        name: "Card One",
        program: { slug: "ur", name: "UR", kind: "points" } as never,
        cents_per_dollar: "4.5",
        multiplier: "3",
        base_only: false,
        reasons: [],
      },
    ],
    leaders: ["c1"],
    runner_up_id: null,
    overlap: false,
    gap: false,
    gain_cents_per_dollar: "0",
    gain_cents: 0,
    ...over,
  };
}

function coverage(categories: CategoryCoverage[], top: string[]): Coverage {
  return {
    as_of: "2026-12-22",
    period_start: "2025-12-22",
    period_end: "2026-12-22",
    member: { id: "m1", name: "You" },
    overlap_tolerance: "0.25",
    gap_threshold: "1.5",
    cards: [],
    categories,
    top,
    overlaps: [],
    gaps: [],
    redundant: [],
    reasons: [],
    disclaimers: [],
  };
}

describe("cardPicks", () => {
  it("puts your top spending categories first and skips gaps", () => {
    const cov = coverage(
      [
        category("dining", { spend_cents: 100 }),
        category("gas", { spend_cents: 900, gap: true }),
        category("groceries", { spend_cents: 500 }),
        category("travel"),
      ],
      ["gas", "groceries", "dining"],
    );
    expect(cardPicks(cov, 3).map((p) => p.categorySlug)).toEqual(["groceries", "dining", "travel"]);
  });

  it("skips categories with no card", () => {
    const cov = coverage([category("dining", { cards: [] }), category("gas")], []);
    expect(cardPicks(cov).map((p) => p.categorySlug)).toEqual(["gas"]);
  });
});

describe("alerts", () => {
  const today = "2026-12-22";

  it("flags announced, unactivated quarters on open cards only", () => {
    const quarter = {
      year: 2027,
      quarter: 1,
      categories: ["Gas", "Groceries"],
      activated: false,
      activation_deadline: "2027-03-14",
      current: false,
      yours: false,
    };
    const cards = [
      walletCard({ rotating: [quarter] }),
      walletCard({ id: "c2", rotating: [{ ...quarter, activated: true }] }),
      walletCard({ id: "c3", status: "closed", rotating: [quarter] }),
      walletCard({ id: "c4", rotating: [{ ...quarter, categories: [] }] }),
      walletCard({ id: "c5", rotating: [{ ...quarter, activation_deadline: "2026-12-01" }] }),
    ];
    const alerts = activationAlerts(cards, today);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ href: "/wallet/c1", days: 82, tone: "info" });
    expect(alerts[0]?.title).toBe("Activate Q1 on Freedom Flex");
  });

  it("flags credits that reset soon with money left", () => {
    const item: CreditItem = {
      card: { id: "c1", name: "Gold", nickname: null, color: "#000" },
      key: "dining",
      name: "Dining credit",
      amount_cents: 1000,
      used_cents: 0,
      left_cents: 1000,
      locked: false,
      period_start: "2026-12-01",
      next_reset: "2027-01-01",
      days_until_reset: 10,
      resets_soon: true,
    };
    const alerts = creditAlerts([item, { ...item, key: "uber", resets_soon: false }]);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.title).toBe("$10.00 Dining credit on Gold resets in 10 days");
    expect(alerts[0]?.href).toBe("/wallet/c1?tab=credits");
  });

  it("groups a card's credits that reset on the same day", () => {
    const item: CreditItem = {
      card: { id: "c1", name: "Gold", nickname: "Daily", color: "#000" },
      key: "dining",
      name: "Dining credit",
      amount_cents: 1000,
      used_cents: 0,
      left_cents: 1000,
      locked: false,
      period_start: "2026-12-01",
      next_reset: "2027-01-01",
      days_until_reset: 10,
      resets_soon: true,
    };
    const alerts = creditAlerts([
      item,
      { ...item, key: "resy", name: "Resy credit", left_cents: 5000 },
      { ...item, key: "locked", locked: true },
    ]);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.title).toBe("$60.00 in credits on Daily resets in 10 days");
    expect(alerts[0]?.detail).toContain("Dining credit ($10.00), Resy credit ($50.00)");
  });

  it("flags running bonuses near their deadline", () => {
    const base = {
      card: { id: "c1", name: "Sapphire", nickname: null, color: "#000" },
      as_of: today,
      tracked: false,
      received_on: null,
      offer: { deadline_on: "2027-01-20" },
      catalog_offer: null,
      progress: { status: "at_risk", days_left: 29, remaining_cents: 150000 },
    } as unknown as Bonus;
    const alerts = bonusAlerts([
      base,
      { ...base, received_on: "2026-12-01" },
      { ...base, progress: { ...base.progress, status: "met" } } as Bonus,
      { ...base, progress: { ...base.progress, days_left: 80 } } as Bonus,
    ]);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ tone: "warn", href: "/wallet/c1?tab=bonus", days: 29 });
  });

  it("sorts soonest first, warnings first on a tie", () => {
    const a = (id: string, days: number, tone: Alert["tone"]): Alert => ({
      id,
      days,
      tone,
      title: id,
      detail: "",
      href: "/",
      cta: "",
    });
    expect(
      sortAlerts([a("late", 30, "warn"), a("tip", 5, "info"), a("warn", 5, "warn")]).map(
        (x) => x.id,
      ),
    ).toEqual(["warn", "tip", "late"]);
  });

  it("only checks bonuses on recently opened open cards", () => {
    const cards = [
      walletCard({ id: "new", opened_on: "2026-10-01" }),
      walletCard({ id: "old", opened_on: "2024-01-01" }),
      walletCard({ id: "closed", opened_on: "2026-10-01", status: "closed" }),
    ];
    expect(bonusCandidates(cards, today).map((c) => c.id)).toEqual(["new"]);
  });
});
