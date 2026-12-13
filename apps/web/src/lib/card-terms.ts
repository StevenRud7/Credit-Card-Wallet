import { formatUsd } from "@/lib/format";

export interface CapLike {
  amount_cents: number;
  period: "month" | "quarter" | "calendar_year" | "cardmember_year" | "lifetime";
  rate_after_cap: string;
}

export interface RuleLike {
  match_type: "base" | "category" | "merchant" | "portal" | "rotating" | "choice";
  category: { name: string } | null;
  merchant: { name: string } | null;
  multiplier: string;
  cap: CapLike | null;
}

const PERIOD: Record<CapLike["period"], string> = {
  month: "per month",
  quarter: "per quarter",
  calendar_year: "per calendar year",
  cardmember_year: "per cardmember year",
  lifetime: "in total",
};

export const CAP_PERIODS = Object.keys(PERIOD) as CapLike["period"][];

export function periodLabel(period: CapLike["period"]): string {
  return PERIOD[period];
}

/** "3x on Dining, up to $1,500.00 per quarter, then 1x" */
export function ruleText(rule: RuleLike): string {
  const target =
    rule.match_type === "base"
      ? "everything else"
      : rule.match_type === "merchant"
        ? `at ${rule.merchant?.name ?? "a merchant"}`
        : rule.match_type === "portal"
          ? `${rule.category ? `${rule.category.name} ` : ""}booked through the card's portal`
          : rule.match_type === "rotating"
            ? "the rotating quarterly categories"
            : rule.match_type === "choice"
              ? `your chosen category${rule.category ? ` (${rule.category.name})` : ""}`
              : `on ${rule.category?.name ?? "a category"}`;
  const cap = rule.cap
    ? `, up to ${formatUsd(rule.cap.amount_cents)} ${PERIOD[rule.cap.period]}, then ${rule.cap.rate_after_cap}x`
    : "";
  return `${rule.multiplier}x ${target}${cap}`;
}

/** A rate typed by the user: a number from 0 to 100 with up to 4 decimals. */
export function rateError(text: string): string | null {
  const t = text.trim();
  if (!/^\d+(\.\d{1,4})?$/.test(t)) return "Enter a rate like 3 or 1.5";
  if (Number(t) > 100) return "At most 100x";
  return null;
}

/** The current quarter and the next seven, for the quarter picker. */
export function upcomingQuarters(today: string): { year: number; quarter: number }[] {
  const [y, m] = today.split("-").map(Number);
  if (y === undefined || m === undefined) return [];
  const start = y * 4 + Math.floor((m - 1) / 3);
  return Array.from({ length: 8 }, (_, i) => ({
    year: Math.floor((start + i) / 4),
    quarter: ((start + i) % 4) + 1,
  }));
}
