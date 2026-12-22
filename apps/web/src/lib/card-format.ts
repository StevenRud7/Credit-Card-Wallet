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

/**
 * Earn lines best first, for headline tiles: portal-only rates after the rest (they need
 * booking through the issuer), then the higher rate; on a tie, a category beats a single
 * merchant, and a merchant the card is named after (Apple on Apple Card) comes first.
 */
export function rankEarnLines(lines: EarnLine[], cardName: string): EarnLine[] {
  const name = cardName.toLowerCase();
  const portal = (l: EarnLine) => (l.earn.match_type === "portal" ? 1 : 0);
  const merchant = (l: EarnLine) => (l.earn.match_type === "merchant" ? 1 : 0);
  const named = (l: EarnLine) =>
    l.earn.merchant && name.includes(l.earn.merchant.toLowerCase()) ? 0 : 1;
  return [...lines].sort(
    (a, b) =>
      portal(a) - portal(b) ||
      Number(b.earn.multiplier) - Number(a.earn.multiplier) ||
      merchant(a) - merchant(b) ||
      named(a) - named(b),
  );
}

/**
 * The best bonus line for a headline, with how many other merchants share its rate
 * ("Apple and 10 more merchants"). Null when the card only has an everywhere rate.
 */
export function topEarnLine(
  earn: EarnSummary[],
  cardName: string,
): { line: EarnLine; label: string } | null {
  const ranked = rankEarnLines(
    earnLines(earn).filter((l) => l.earn.match_type !== "base"),
    cardName,
  );
  const best = ranked[0];
  if (!best) return null;
  if (best.earn.match_type !== "merchant") return { line: best, label: best.label };
  const others = ranked
    .slice(1)
    .filter((l) => l.earn.match_type === "merchant" && l.earn.multiplier === best.earn.multiplier)
    .reduce((n, l) => n + l.label.split(", ").length, 0);
  const label =
    others > 0 ? `${best.label} and ${others} more merchant${others === 1 ? "" : "s"}` : best.label;
  return { line: best, label };
}

/** Every earn line for a card page: best first (see rankEarnLines), everywhere rates last. */
export function orderedEarnLines(earn: EarnSummary[], cardName: string): EarnLine[] {
  const lines = earnLines(earn);
  const base = lines
    .filter((l) => l.earn.match_type === "base")
    .sort((a, b) => Number(b.earn.multiplier) - Number(a.earn.multiplier));
  return [
    ...rankEarnLines(
      lines.filter((l) => l.earn.match_type !== "base"),
      cardName,
    ),
    ...base,
  ];
}

/** The everywhere rate shown beside a headline: the best one (an Apple Pay rate counts). */
export function baseEarn(earn: EarnSummary[]): EarnSummary | undefined {
  return earn
    .filter((e) => e.match_type === "base")
    .sort((a, b) => Number(b.multiplier) - Number(a.multiplier))[0];
}

/** Merchant rules with the same rate and terms read as one line ("3x Netflix, Hulu, ..."). */
export function earnLines(earn: EarnSummary[]): EarnLine[] {
  const lines: EarnLine[] = [];
  const merged = new Map<string, EarnLine>();
  earn.forEach((e, i) => {
    if (e.match_type === "merchant" && e.merchant) {
      const key = `${e.multiplier}|${e.notes ?? ""}|${e.cap_cents ?? ""}|${String(e.apple_pay_only)}`;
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

/** A first-year rewards match in words ("Cashback Match: ..."), or null. */
export function matchText(bonus: Bonus): string | null {
  if (bonus.match_multiplier == null || bonus.match_days == null) return null;
  const how =
    bonus.match_multiplier === "1"
      ? "matched dollar for dollar"
      : `matched at ${bonus.match_multiplier}x`;
  return `Everything you earn in the first ${bonus.match_days} days, ${how}`;
}

/** The welcome offer's headline: the fixed reward, or "Rewards match" for a match alone. */
export function bonusHeadline(bonus: Bonus): string {
  if (bonus.reward_cents != null) return formatUsd(bonus.reward_cents);
  if (bonus.reward_points != null) return `${bonus.reward_points.toLocaleString("en-US")} points`;
  return bonus.match_multiplier != null ? "Rewards match" : "Yes";
}

export function bonusText(bonus: Bonus): string {
  const match = matchText(bonus);
  if (bonus.reward_points == null && bonus.reward_cents == null) return match ?? "";
  const reward =
    bonus.reward_points != null
      ? `${bonus.reward_points.toLocaleString("en-US")} points`
      : formatUsd(bonus.reward_cents ?? 0);
  const fixed = `${reward} after ${formatUsd(bonus.min_spend_cents)} in ${bonus.window_days} days`;
  return match ? `${fixed}, plus a rewards match: ${match.toLowerCase()}` : fixed;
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
