import type { CatalogCard, CreditSummary, EarnSummary, components } from "@rp/api-client";

import { formatDate, formatUsd } from "@/lib/format";

type Kind = CatalogCard["program"]["kind"];
type Bonus = NonNullable<CatalogCard["signup_bonus"]>;
export type Rotating = components["schemas"]["RotatingSummary"];

const CAP_PERIOD: Record<NonNullable<EarnSummary["cap_period"]>, string> = {
  month: "per month",
  quarter: "per quarter",
  calendar_year: "per calendar year",
  cardmember_year: "per cardmember year",
  lifetime: "in total",
};

const FREQUENCY: Record<CreditSummary["frequency"], string> = {
  monthly: "each month",
  quarterly: "each quarter",
  semiannual: "every 6 months",
  annual: "each year",
  every_n_years: "every few years",
};

/** Cash-back cards earn percent; points and miles cards earn multipliers. */
export function rate(multiplier: string, kind: Kind): string {
  return kind === "cash" ? `${multiplier}%` : `${multiplier}x`;
}

export function earnLabel(e: EarnSummary): string {
  const target = e.category ?? e.merchant ?? "Purchases";
  switch (e.match_type) {
    case "base":
      return "Everything else";
    case "portal":
      return `${target} booked through the issuer's travel portal`;
    case "rotating":
      return "Rotating quarterly categories (activate each quarter)";
    case "choice":
      return "A category you choose";
    default:
      return target;
  }
}

export interface EarnLine {
  key: string;
  earn: EarnSummary;
  label: string;
}

/** Merchant rules with the same rate and terms read as one line ("3x Netflix, Hulu, ..."). */
export function earnLines(earn: EarnSummary[]): EarnLine[] {
  const lines: EarnLine[] = [];
  const merged = new Map<string, EarnLine>();
  earn.forEach((e, i) => {
    if (e.match_type === "merchant" && e.merchant) {
      const key = `${e.multiplier}|${e.notes ?? ""}|${e.cap_cents ?? ""}`;
      const line = merged.get(key);
      if (line) {
        line.label = `${line.label}, ${e.merchant}`;
        return;
      }
      const created = { key: `m${i}`, earn: e, label: e.merchant };
      merged.set(key, created);
      lines.push(created);
      return;
    }
    lines.push({ key: `e${i}`, earn: e, label: earnLabel(e) });
  });
  return lines;
}

export function capText(e: EarnSummary, kind: Kind): string | null {
  if (e.cap_cents == null || e.cap_period == null) return null;
  const after = e.rate_after_cap == null ? "" : `, then ${rate(e.rate_after_cap, kind)}`;
  return `on up to ${formatUsd(e.cap_cents)} ${CAP_PERIOD[e.cap_period]}${after}`;
}

export function creditText(c: CreditSummary): string {
  const every =
    c.frequency === "every_n_years" && c.every_n_years
      ? `every ${c.every_n_years} years`
      : FREQUENCY[c.frequency];
  const unlock =
    c.unlock_spend_cents != null
      ? ` after ${formatUsd(c.unlock_spend_cents)} in purchases in a calendar year`
      : "";
  return `${formatUsd(c.amount_cents)} ${every}${unlock}${c.enrollment_required ? " (enrollment required)" : ""}`;
}

const PER_YEAR = { monthly: 12, quarterly: 4, semiannual: 2, annual: 1 } as const;

/** Most a year of recurring credits can be worth (multi-year and spend-unlocked credits
 * excluded). */
export function yearlyCreditCents(credits: CreditSummary[]): number {
  return credits.reduce(
    (sum, c) =>
      c.frequency === "every_n_years" || c.unlock_spend_cents != null
        ? sum
        : sum + c.amount_cents * PER_YEAR[c.frequency],
    0,
  );
}

export function bonusText(bonus: Bonus): string {
  const reward =
    bonus.reward_points != null
      ? `${bonus.reward_points.toLocaleString("en-US")} points`
      : formatUsd(bonus.reward_cents ?? 0);
  return `${reward} after ${formatUsd(bonus.min_spend_cents)} in ${bonus.window_days} days`;
}

export function rotatingText(r: Rotating): string {
  const items = [...r.categories, ...r.merchants].join(", ");
  const deadline = r.activation_deadline
    ? ` (activate by ${formatDate(r.activation_deadline)})`
    : "";
  return `Q${r.quarter} ${r.year}: ${items}${deadline}`;
}

export function feeText(cents: number | null | undefined): string {
  if (cents == null) return "Unknown";
  return cents === 0 ? "$0" : formatUsd(cents);
}
