/** Test data shaped like the API's responses (snake_case, cents, ISO dates). */
import type { components } from "@rp/api-client";

type S = components["schemas"];

export function walletCard(overrides: Partial<S["WalletCard"]> = {}): S["WalletCard"] {
  return {
    id: "c1",
    card: {
      slug: "apple-card",
      name: "Apple Card",
      issuer: "Goldman Sachs Bank USA",
      network: "Mastercard",
      color: "#d4d6db",
      program: { slug: "cash", name: "Daily Cash", kind: "cash", default_cpp: "1" },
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
    ...overrides,
  };
}

export const discoverCard = walletCard({
  id: "c2",
  card: {
    slug: "discover-it-cash-back",
    name: "Discover it Cash Back",
    issuer: "Discover",
    network: "Discover",
    color: "#f58220",
    program: { slug: "discover-cash", name: "Cashback Bonus", kind: "cash", default_cpp: "1" },
    annual_fee_cents: 0,
    last_verified_on: "2026-12-20",
  },
  opened_on: "2026-11-01",
  pays_with_apple_pay: true,
  apple_pay_rules: false,
  rotating: [
    {
      year: 2026,
      quarter: 4,
      categories: ["Amazon", "Target"],
      activated: false,
      activation_deadline: "2026-12-14",
      current: true,
      yours: false,
    },
  ],
});

export const sapphire = walletCard({
  id: "c3",
  card: {
    slug: "chase-sapphire-preferred",
    name: "Chase Sapphire Preferred",
    issuer: "Chase",
    network: "Visa",
    color: "#1b3a6b",
    program: { slug: "chase-ur", name: "Ultimate Rewards", kind: "points", default_cpp: "1.25" },
    annual_fee_cents: 9500,
    last_verified_on: "2026-12-21",
  },
  status: "closed",
  closed_on: "2026-06-30",
  opened_on: "2024-03-10",
  apple_pay_rules: false,
});

export function terms(overrides: Partial<S["CardTermsResponse"]> = {}): S["CardTermsResponse"] {
  return {
    user_card_id: "c1",
    card_name: "Apple Card",
    customized: false,
    catalog_rules: [
      {
        id: "r1",
        match_type: "merchant",
        category: null,
        merchant: { slug: "apple", name: "Apple" },
        multiplier: "3",
        cap: null,
        valid_from: "2020-01-01",
        valid_to: null,
        notes: null,
        hidden: false,
        apple_pay_only: false,
      },
      {
        id: "r2",
        match_type: "base",
        category: null,
        merchant: null,
        multiplier: "2",
        cap: null,
        valid_from: "2020-01-01",
        valid_to: null,
        notes: null,
        hidden: false,
        apple_pay_only: true,
      },
      {
        id: "r3",
        match_type: "base",
        category: null,
        merchant: null,
        multiplier: "1",
        cap: null,
        valid_from: "2020-01-01",
        valid_to: null,
        notes: null,
        hidden: false,
        apple_pay_only: false,
      },
    ],
    your_rules: [],
    quarters: [],
    ...overrides,
  };
}

export const earn = (
  multiplier: string,
  match_type: S["EarnSummary"]["match_type"],
  extra: Partial<S["EarnSummary"]> = {},
): S["EarnSummary"] => ({
  multiplier,
  match_type,
  category: null,
  merchant: null,
  cap_cents: null,
  cap_period: null,
  rate_after_cap: null,
  requires_activation: false,
  apple_pay_only: false,
  notes: null,
  ...extra,
});

export function catalogCard(overrides: Partial<S["CatalogCard"]> = {}): S["CatalogCard"] {
  return {
    slug: "apple-card",
    name: "Apple Card",
    issuer: "Goldman Sachs Bank USA",
    issuer_slug: "goldman-sachs",
    network: "Mastercard",
    network_slug: "mastercard",
    program: { slug: "cash", name: "Daily Cash", kind: "cash", default_cpp: "1" },
    color: "#d4d6db",
    status: "available",
    public_url: "https://www.apple.com/apple-card/",
    last_verified_on: "2026-12-22",
    annual_fee_cents: 0,
    first_year_fee_cents: null,
    fx_fee_bps: 0,
    earn: [
      earn("3", "merchant", { merchant: "Apple" }),
      earn("2", "base", { apple_pay_only: true }),
      earn("1", "base"),
    ],
    credits: [],
    signup_bonus: null,
    rotating: null,
    ...overrides,
  };
}

export const sapphireCatalog = catalogCard({
  slug: "chase-sapphire-preferred",
  name: "Chase Sapphire Preferred",
  issuer: "Chase",
  issuer_slug: "chase",
  network: "Visa",
  network_slug: "visa",
  program: { slug: "chase-ur", name: "Ultimate Rewards", kind: "points", default_cpp: "1.25" },
  color: "#1b3a6b",
  public_url: null,
  annual_fee_cents: 9500,
  earn: [earn("3", "category", { category: "Dining" }), earn("1", "base")],
  signup_bonus: {
    reward_points: 60000,
    reward_cents: null,
    min_spend_cents: 400000,
    window_days: 90,
    match_multiplier: null,
    match_days: null,
    eligibility_notes: null,
  },
});

export function catalogResponse(cards: S["CatalogCard"][]): S["CatalogCardsResponse"] {
  return { as_of: "2026-12-23", cards, disclaimer: "Card terms change." };
}

export const oneMember = {
  members: [
    {
      id: "m1",
      name: "You",
      is_primary: true,
      open_cards: 1,
      total_cards: 1,
      new_cards_24: 1,
      next_drop_on: null,
      pooling: [],
    },
  ],
};

export const twoMembers = {
  members: [
    ...oneMember.members,
    {
      id: "m2",
      name: "Sam",
      is_primary: false,
      open_cards: 0,
      total_cards: 0,
      new_cards_24: 0,
      next_drop_on: null,
      pooling: [],
    },
  ],
};
