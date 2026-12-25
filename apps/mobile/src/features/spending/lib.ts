/**
 * Pure helpers for spending: the form draft (same fields and rules as the web's
 * spending-form.tsx), month grouping for the list, and labels. Money is integer cents.
 */
import type { components } from "@rp/api-client";
import { centsToInput, parseDollarsToCents, todayIso } from "@rp/shared/format";
import type { InfiniteData, QueryClient } from "@tanstack/react-query";

import { TX_KEY } from "@/lib/keys";

export type Tx = components["schemas"]["TransactionOut"];
export type TxPage = components["schemas"]["TransactionsResponse"];
export type QuickAdd = components["schemas"]["QuickAddOut"];
export type WalletCard = components["schemas"]["WalletCard"];
export type CardRef = components["schemas"]["CardRef"];
export type Bill = components["schemas"]["RecurringOut"];
export type Frequency = Bill["frequency"];
export type MerchantInfo = components["schemas"]["MerchantInfo"];

export interface Draft {
  occurredOn: string;
  amount: string;
  kind: "purchase" | "refund";
  merchantText: string;
  merchantSlug: string | null;
  categorySlug: string;
  cardId: string;
  note: string;
  viaPortal: boolean;
  /** Paid with Apple Pay: the user's pick, or null to follow the card's setting. */
  applePay: boolean | null;
}

export function emptyDraft(): Draft {
  return {
    occurredOn: todayIso(),
    amount: "",
    kind: "purchase",
    merchantText: "",
    merchantSlug: null,
    categorySlug: "",
    cardId: "",
    note: "",
    viaPortal: false,
    applePay: null,
  };
}

export function draftFromTx(tx: Tx): Draft {
  return {
    occurredOn: tx.occurred_on,
    amount: centsToInput(tx.amount_cents),
    kind: tx.kind,
    merchantText: tx.merchant_text,
    merchantSlug: tx.merchant?.slug ?? null,
    categorySlug: tx.category.slug,
    cardId: tx.card?.id ?? "",
    note: tx.note ?? "",
    viaPortal: tx.via_portal,
    applePay: tx.paid_with_apple_pay,
  };
}

export function draftFromQuickAdd(q: QuickAdd, base: Draft = emptyDraft()): Draft {
  return {
    ...base,
    amount: q.default_amount_cents == null ? base.amount : centsToInput(q.default_amount_cents),
    merchantText: q.merchant_text,
    merchantSlug: q.merchant?.slug ?? null,
    categorySlug: q.category.slug,
    cardId: q.card?.id ?? base.cardId,
  };
}

export type DraftErrors = Partial<Record<"amount" | "merchantText" | "occurredOn", string>>;

/** The web's rules: a positive amount, a merchant and a date. */
export function validateDraft(draft: Draft): { cents: number | null; errors: DraftErrors } {
  const cents = parseDollarsToCents(draft.amount);
  const errors: DraftErrors = {};
  if (cents == null || cents <= 0) errors.amount = "Enter an amount like 42.50.";
  if (!draft.merchantText.trim()) errors.merchantText = "Enter a merchant.";
  if (!draft.occurredOn) errors.occurredOn = "Pick a date.";
  return { cents: cents != null && cents > 0 ? cents : null, errors };
}

/** The request fields shared by create (POST) and edit (PATCH), exactly as the web sends. */
/** `paidWithApplePay` comes from @rp/shared/apple-pay (null unless the form asked). */
export function txFields(
  draft: Draft,
  amountCents: number,
  paidWithApplePay: boolean | null = null,
) {
  return {
    occurred_on: draft.occurredOn,
    amount_cents: amountCents,
    kind: draft.kind,
    merchant_slug: draft.merchantSlug,
    merchant_text: draft.merchantText,
    category_slug: draft.categorySlug || null,
    user_card_id: draft.cardId || null,
    note: draft.note.trim() || null,
    via_portal: draft.viaPortal,
    paid_with_apple_pay: paidWithApplePay,
  };
}

export function sameDraft(a: Draft, b: Draft): boolean {
  return (Object.keys(a) as (keyof Draft)[]).every((k) => a[k] === b[k]);
}

/** "Amex Gold" or "Groceries card · Amex Gold" (the web's label). */
export function walletCardLabel(c: WalletCard): string {
  return c.nickname ? `${c.nickname} · ${c.card.name}` : c.card.name;
}

export function cardRefLabel(c: CardRef | null | undefined): string {
  return c ? (c.nickname ?? c.name) : "Unknown card";
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "2026-12" -> "December 2026". */
export function monthTitle(month: string): string {
  const [y, m] = month.split("-").map(Number);
  const name = m ? MONTHS[m - 1] : undefined;
  return name && y ? `${name} ${y}` : month;
}

/** "2026-12-04" -> "Dec 4". */
export function shortDate(iso: string): string {
  const [, m, d] = iso.split("-").map(Number);
  const name = m ? MONTHS[m - 1] : undefined;
  return name && d ? `${name.slice(0, 3)} ${d}` : iso;
}

export interface MonthSection {
  key: string;
  title: string;
  /** Purchases minus refunds in the month (of the rows loaded so far). */
  netCents: number;
  data: Tx[];
}

/** Newest-first transactions grouped into calendar months, keeping the API's order. */
export function monthSections(txs: readonly Tx[]): MonthSection[] {
  const sections: MonthSection[] = [];
  for (const tx of txs) {
    const key = tx.occurred_on.slice(0, 7);
    let section = sections.at(-1);
    if (section?.key !== key) {
      section = { key, title: monthTitle(key), netCents: 0, data: [] };
      sections.push(section);
    }
    section.data.push(tx);
    section.netCents += tx.kind === "refund" ? -tx.amount_cents : tx.amount_cents;
  }
  return sections;
}

/**
 * A transaction already loaded by a Spending list (there is no GET by id). Looks through
 * every cached transactions query: plain pages and infinite lists.
 */
export function findCachedTx(client: QueryClient, id: string): Tx | undefined {
  for (const [, data] of client.getQueriesData({ queryKey: TX_KEY })) {
    const pages: unknown[] =
      data && typeof data === "object" && "pages" in data
        ? (data as InfiniteData<unknown>).pages
        : [data];
    for (const page of pages) {
      if (page && typeof page === "object" && "transactions" in page) {
        const hit = (page as TxPage).transactions.find((t) => t.id === id);
        if (hit) return hit;
      }
    }
  }
  return undefined;
}

export const FREQUENCY_LABEL: Record<Frequency, string> = {
  weekly: "Weekly",
  biweekly: "Every 2 weeks",
  monthly: "Monthly",
  quarterly: "Every 3 months",
  annually: "Yearly",
};

export const FREQUENCIES = Object.keys(FREQUENCY_LABEL) as Frequency[];
