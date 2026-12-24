/**
 * Pure helpers for Compare, two-card compare and the card detail's "Compared with your
 * cards" (no React). They sit on top of @rp/shared/compare and add the mobile wording:
 * every line names your card, and "no spending" is said, never shown as 100%.
 */
import { feeText } from "@rp/shared/card-format";
import {
  cpd,
  rateOverlapPct,
  rateSummary,
  signedCpd,
  VERDICT_LABEL,
  type CategoryRate,
  type FitResult,
  type HeadToHead,
  type HeadToHeadRow,
  type RateCard,
  type SpendingBasis,
  type Verdict,
} from "@rp/shared/compare";
import { formatUsd } from "@rp/shared/format";
import { signedUsd } from "@rp/shared/recommendations";

import type { Tone } from "@/ui/badge";

/** Slugs from a `?card=a,b` param: trimmed, no blanks or repeats, at most `max`. */
export function parseSlugs(value: string | string[] | undefined, max: number): string[] {
  const raw = Array.isArray(value) ? value.join(",") : (value ?? "");
  return [
    ...new Set(
      raw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ].slice(0, max);
}

/** "3x Ultimate Rewards" / "3% cash back": the earn rate as the issuer states it. */
export function earnText(card: RateCard): string {
  const m = String(Number(card.multiplier));
  return card.program.slug === "cash" ? `${m}% cash back` : `${m}x ${card.program.name}`;
}

/** "Your Blue Cash Everyday" / "None of your cards": who the candidate is up against. */
export function yourCardName(rate: CategoryRate): string {
  return rate.your_best ? `Your ${rate.your_best.name}` : "None of your cards";
}

export type RateFilter = Verdict | "all";

export const RATE_FILTERS: readonly { value: RateFilter; label: string }[] = [
  { value: "better", label: "Earns more" },
  { value: "same", label: "Same" },
  { value: "worse", label: "Earns less" },
  { value: "all", label: "All" },
];

export const TOP_SPENDING = 3;

/**
 * The rate rows for a filter. "Earns more" also brings your top spending categories that
 * aren't better, so where your money goes is always on screen next to where it wins.
 */
export function filteredRates(
  rates: readonly CategoryRate[],
  filter: RateFilter,
): { main: CategoryRate[]; topSpending: CategoryRate[] } {
  const main = filter === "all" ? [...rates] : rates.filter((r) => r.verdict === filter);
  const topSpending =
    filter === "better"
      ? rates
          .filter((r) => r.spend_cents > 0 && r.verdict !== "better")
          .sort((a, b) => b.spend_cents - a.spend_cents)
          .slice(0, TOP_SPENDING)
      : [];
  return { main, topSpending };
}

/** The rate details as short lines: caps, "if you choose it", your card's own limits. */
export function rateNotes(rate: CategoryRate): string[] {
  const mine = rate.your_best;
  return [
    ...rate.candidate.reasons.map((r) => `This card: ${r}`),
    ...(mine ? mine.reasons.map((r) => `Your ${mine.name}: ${r}`) : []),
  ];
}

/** One rate row read aloud: both rates, the difference, your spending and the gain. */
export function rateA11y(rate: CategoryRate): string {
  const mine = rate.your_best
    ? `${yourCardName(rate)}, ${cpd(rate.your_best.cents_per_dollar)} per dollar`
    : "None of your cards earns extra here";
  const spend =
    rate.spend_cents > 0
      ? ` You spend ${formatUsd(rate.spend_cents)} a year here: ${signedUsd(rate.gain_cents)} a year.`
      : " No spending here yet.";
  const notes = rateNotes(rate);
  return `${rate.category.name}: ${VERDICT_LABEL[rate.verdict]}. This card ${cpd(rate.candidate.cents_per_dollar)} per dollar, ${earnText(rate.candidate)}. ${mine}. Difference ${signedCpd(rate.edge_cents_per_dollar)} per dollar.${spend}${notes.length ? ` ${notes.join(". ")}.` : ""}`;
}

export const VERDICT_TONE: Record<Verdict, Tone> = {
  better: "success",
  same: "neutral",
  worse: "warning",
};

/** The reward (rate) overlap meter: spending doesn't matter here. */
export function rewardOverlap(result: FitResult): { pct: number; text: string } {
  const pct = rateOverlapPct(result);
  return { pct, text: `${String(pct)}% overlap. ${rateSummary(result)}` };
}

/** True when the fit had any spending behind it at all. */
export function hasSpending(result: FitResult): boolean {
  return result.rates.some((r) => r.spend_cents > 0);
}

/**
 * The spending overlap meter: how much of your spending it doesn't improve. With no
 * spending the percentage means nothing, so `pct` is null and the text says so.
 */
export function spendingOverlap(
  result: FitResult,
  basis: SpendingBasis,
): { pct: number | null; text: string } {
  if (!hasSpending(result)) {
    return {
      pct: null,
      text: "No spending logged yet, so there's nothing to overlap. The reward overlap above still applies.",
    };
  }
  const pct = Math.max(0, Math.min(100, Math.round(Number(result.overlap_pct))));
  const whose = basis.source === "typical" ? "typical U.S. household spending" : "your spending";
  return {
    pct,
    text: `${String(pct)}% overlap. Beats your best card on ${String(100 - pct)}% of ${whose}.`,
  };
}

/** A one-line verdict with a labelled tone (color always comes with words). */
export function verdictFor(result: FitResult): { badge: string; tone: Tone; text: string } {
  const net = result.steady_state_net_cents;
  const first = result.first_year_net_cents;
  const fee = feeText(result.annual_fee_cents);
  const better = result.rate_overlap.better;
  const where =
    better > 0
      ? `It earns more than your cards in ${String(better)} ${better === 1 ? "category" : "categories"}`
      : "Your cards already match or beat it in every category";
  if (net > 0) {
    return {
      badge: "Adds value",
      tone: "success",
      text: `Adds ${signedUsd(net)} a year to your cards after the ${fee} fee. ${where}.`,
    };
  }
  if (first > 0) {
    return {
      badge: "First year only",
      tone: "warning",
      text: `Worth ${signedUsd(first)} in the first year with the bonus, then ${signedUsd(net)} a year after the ${fee} fee. ${where}.`,
    };
  }
  return {
    badge: "Doesn't add value",
    tone: "neutral",
    text: `${signedUsd(net)} a year after the ${fee} fee on your spending. ${where}.`,
  };
}

// ---- two cards ----

/** "Sapphire Preferred earns more in 4 categories, Gold Card in 2, ..." */
export function winsText(h: HeadToHead, aName: string, bName: string): string {
  const n = (count: number) => `${String(count)} ${count === 1 ? "category" : "categories"}`;
  const parts = [`${aName} earns more in ${n(h.aWins)}`, `${bName} in ${n(h.bWins)}`];
  if (h.ties > 0) parts.push(`they tie in ${n(h.ties)}`);
  if (h.yoursWins > 0) parts.push(`your cards match or beat both in ${n(h.yoursWins)}`);
  return `${parts.join(", ")}.`;
}

/** Rows where the two cards' rates differ, or your card beats both. */
export function differingRows(rows: readonly HeadToHeadRow[]): HeadToHeadRow[] {
  return rows.filter((r) => r.a.cents_per_dollar !== r.b.cents_per_dollar || r.winner === "yours");
}

/** One head-to-head row read aloud, with the winner. */
export function headToHeadA11y(row: HeadToHeadRow, aName: string, bName: string): string {
  const winner =
    row.winner === "a"
      ? `${aName} earns the most`
      : row.winner === "b"
        ? `${bName} earns the most`
        : row.winner === "yours"
          ? `Your ${row.yourBest?.name ?? "card"} matches or beats both`
          : "The two cards tie";
  const mine = row.yourBest
    ? `your ${row.yourBest.name} ${cpd(row.yourBest.cents_per_dollar)}`
    : "none of your cards earns extra here";
  const spend = row.spendCents > 0 ? ` You spend ${formatUsd(row.spendCents)} a year here.` : "";
  return `${row.category}: ${aName} ${cpd(row.a.cents_per_dollar)}, ${bName} ${cpd(row.b.cents_per_dollar)}, ${mine}. ${winner}.${spend}`;
}
