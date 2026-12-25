/** API fixtures for the Spending and Best card screen tests. */
import type { components } from "@rp/api-client";

type WalletCard = components["schemas"]["WalletCard"];
type Tx = components["schemas"]["TransactionOut"];

function walletCard(
  id: string,
  name: string,
  issuer: string,
  member = { id: "m1", name: "You" },
): WalletCard {
  return {
    id,
    card: {
      slug: name.toLowerCase().replaceAll(" ", "-"),
      name,
      issuer,
      network: "Mastercard",
      color: "#d4d6db",
      program: { slug: "cash", name: "Cash back", kind: "cash", default_cpp: "1" },
      annual_fee_cents: 0,
      last_verified_on: "2026-12-22",
    },
    member,
    opened_on: "2026-01-05",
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
}

export const appleCard = {
  ...walletCard("c1", "Apple Card", "Goldman Sachs Bank USA"),
  pays_with_apple_pay: true,
  apple_pay_rules: true,
};
export const amexGold = walletCard("c2", "Amex Gold", "American Express");
export const WALLET = { cards: [appleCard, amexGold] };

export const CATEGORIES = [
  { slug: "dining", name: "Dining", parent: null, description: null, apple_pay_accepted: true },
  {
    slug: "groceries",
    name: "Groceries",
    parent: null,
    description: null,
    apple_pay_accepted: true,
  },
  {
    slug: "wholesale_clubs",
    name: "Wholesale clubs",
    parent: null,
    description: null,
    apple_pay_accepted: true,
  },
  {
    slug: "utilities",
    name: "Utilities",
    parent: null,
    description: null,
    apple_pay_accepted: false,
  },
];

export const ONE_MEMBER = {
  members: [
    { id: "m1", name: "You", is_primary: true, open_cards: 2, total_cards: 2, new_cards_24: 1 },
  ],
};

export const COSTCO = {
  slug: "costco",
  name: "Costco",
  aliases: [],
  default_category: { slug: "wholesale_clubs", name: "Wholesale clubs" },
  confidence: "high" as const,
};

export function tx(
  id: string,
  merchant: string,
  occurredOn: string,
  cents: number,
  extra: Partial<Tx> = {},
): Tx {
  return {
    id,
    occurred_on: occurredOn,
    kind: "purchase",
    amount_cents: cents,
    merchant_text: merchant,
    merchant: null,
    category: { slug: "dining", name: "Dining" },
    category_source: "merchant",
    card: { id: "c1", name: "Apple Card", nickname: null, color: "#d4d6db" },
    source: "manual",
    via_portal: false,
    paid_with_apple_pay: null,
    note: null,
    ...extra,
  };
}

export function bestCard(merchant: typeof COSTCO | null, category = COSTCO.default_category) {
  return {
    on: "2026-12-23",
    amount_cents: 10000,
    portal: false,
    merchant: merchant ? { slug: merchant.slug, name: merchant.name } : null,
    category,
    rankings: [
      {
        card: { id: "c2", name: "Amex Gold", nickname: null, color: "#c9a24b" },
        program: "Membership Rewards",
        value_cents: 400,
        cents_per_dollar: "4.0",
        effective_multiplier: "4",
        reasons: ["4x at this category"],
      },
      {
        card: { id: "c1", name: "Apple Card", nickname: null, color: "#d4d6db" },
        program: "Cash back",
        value_cents: 100,
        cents_per_dollar: "1.0",
        effective_multiplier: "1",
        reasons: [],
      },
    ],
    notes: [],
  };
}
