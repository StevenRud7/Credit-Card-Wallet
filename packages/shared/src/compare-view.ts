/**
 * Compare page text: the verdict, the two overlap measures, the rate filter and the
 * two-card links. Pure display logic over POST /recommendations/fit (web and mobile),
 * building on ./compare.
 */
import {
  cpd,
  type CategoryRate,
  type FitResult,
  type HeadToHead,
  type HeadToHeadRow,
  type RateCard,
  type SpendingBasis,
  type Verdict,
} from "./compare";
import { formatUsd } from "./format";
import { overlapSplit, sharePct, signedUsd } from "./recommendations";

// ---- verdict ----

export type VerdictTone = "good" | "mixed" | "poor";

export interface FitVerdict {
  tone: VerdictTone;
  /** "Worth adding: +$145.00 a year after the fee". */
  title: string;
  /** One line of context under the title. */
  detail: string;
}

/** Share of the spending used where the candidate beats your best card (0-100). */
export function spendingWinPct(result: FitResult): number | null {
  const split = overlapSplit(result.categories);
  if (split.totalCents <= 0) return null;
  return sharePct(split.wonCents, split.totalCents);
}

/**
 * A plain answer for one candidate: worth adding, good for the first year only, mostly
 * overlapping your cards, or costing more than it adds.
 */
export function fitVerdict(result: FitResult): FitVerdict {
  const net = result.steady_state_net_cents;
  const first = result.first_year_net_cents;
  const { better } = result.rate_overlap;
  const total = result.rate_overlap.better + result.rate_overlap.same + result.rate_overlap.worse;
  const fee = result.annual_fee_cents;
  const feeNote = fee > 0 ? "after the fee" : "with no annual fee";
  const ratesLine =
    better > 0
      ? `It earns more than your cards in ${String(better)} of ${String(total)} categories.`
      : "Your cards already match or beat its rates everywhere.";
  if (net > 0) {
    return {
      tone: "good",
      title: `Worth adding: ${signedUsd(net)} a year ${feeNote}`,
      detail: `${ratesLine} First year: ${signedUsd(first)} with the bonus and credits.`,
    };
  }
  if (first > 0) {
    return {
      tone: "mixed",
      title: `Good for the first year: ${signedUsd(first)}, then ${signedUsd(net)} a year`,
      detail: `${ratesLine} After the first year it adds less than its ${formatUsd(fee)} fee.`,
    };
  }
  if (better === 0 || (spendingWinPct(result) ?? 0) < 20) {
    return {
      tone: "poor",
      title: "Mostly overlaps your cards",
      detail: `${ratesLine} It adds ${signedUsd(net)} a year ${feeNote}.`,
    };
  }
  return {
    tone: "poor",
    title: `Costs more than it adds: ${signedUsd(net)} a year ${feeNote}`,
    detail: ratesLine,
  };
}

/** "Groceries: 6¢ per $1 vs 3¢ on your Blue Cash Everyday". */
export function rateLine(r: CategoryRate): string {
  const mine = r.your_best
    ? `${cpd(r.your_best.cents_per_dollar)} on your ${r.your_best.name}`
    : "none of your cards earns anything there";
  return `${r.category.name}: ${cpd(r.candidate.cents_per_dollar)} per $1 vs ${mine}`;
}

/**
 * Where the candidate earns more, naming your card: the API's highlights, or (when it
 * has none) one line per category it beats, biggest edge first.
 */
export function earnsMoreLines(result: FitResult, limit = 5): string[] {
  if (result.highlights.length > 0) return result.highlights.slice(0, limit);
  return result.rates
    .filter((r) => r.verdict === "better")
    .sort((a, b) => Number(b.edge_cents_per_dollar) - Number(a.edge_cents_per_dollar))
    .slice(0, limit)
    .map(rateLine);
}

// ---- the two overlap measures ----

/** "Your cards already match or beat it in 9 of 14 categories." */
export function rateOverlapText(result: FitResult): string {
  const { better, same, worse } = result.rate_overlap;
  const total = better + same + worse;
  if (total === 0) return "No categories to compare.";
  const covered = same + worse;
  if (covered === total) return "Your cards already match or beat it in every category.";
  if (covered === 0) return `It earns more than your cards in all ${String(total)} categories.`;
  return `Your cards already match or beat it in ${String(covered)} of ${String(total)} categories.`;
}

/** Whose spending the values use, as a noun phrase. */
export function spendingNoun(source: SpendingBasis["source"]): string {
  switch (source) {
    case "transactions":
      return "your spending";
    case "profile":
      return "the budget you entered";
    case "typical":
      return "typical spending";
    case "blended":
      return "your spending (blended with typical)";
  }
}

/** "It beats your best card on 40% of your spending ($1,200.00 of $3,000.00)." */
export function spendingOverlapText(result: FitResult, source: SpendingBasis["source"]): string {
  const split = overlapSplit(result.categories);
  if (split.totalCents <= 0) return "No spending to compare yet.";
  const pct = sharePct(split.wonCents, split.totalCents);
  const noun = spendingNoun(source);
  if (pct === 0) return `Your cards already do as well or better on all of ${noun}.`;
  return `It beats your best card on ${String(pct)}% of ${noun} (${formatUsd(split.wonCents)} of ${formatUsd(split.totalCents)}).`;
}

// ---- the rate table ----

export type RateFilter = "focus" | "all" | Verdict;

export const RATE_FILTER_LABEL: Record<RateFilter, string> = {
  focus: "What matters",
  all: "All",
  better: "Earns more",
  same: "Same",
  worse: "Earns less",
};

/**
 * Rows for a filter, in the API's order. "focus" is every category it earns more in plus
 * your top spending categories; with neither, the first few rows.
 */
export function filterRates(
  rates: readonly CategoryRate[],
  filter: RateFilter,
  topSpend = 5,
): CategoryRate[] {
  if (filter === "all") return [...rates];
  if (filter !== "focus") return rates.filter((r) => r.verdict === filter);
  const top = new Set(
    [...rates]
      .filter((r) => r.spend_cents > 0)
      .sort((a, b) => b.spend_cents - a.spend_cents)
      .slice(0, topSpend)
      .map((r) => r.category.slug),
  );
  const rows = rates.filter((r) => r.verdict === "better" || top.has(r.category.slug));
  return rows.length > 0 ? rows : rates.slice(0, 6);
}

/** Caps, rotating quarters, "if you choose it": the fine print on a rate. */
export function rateNotes(card: RateCard): string {
  return card.reasons.join(" · ");
}

// ---- two cards head to head ----

/** The name of whoever wins a row. */
export function winnerName(row: HeadToHeadRow, aName: string, bName: string): string {
  switch (row.winner) {
    case "a":
      return aName;
    case "b":
      return bName;
    case "tie":
      return "Tie";
    case "yours":
      return row.yourBest ? `Your ${row.yourBest.name}` : "Your cards";
  }
}

function categories(n: number): string {
  return `${String(n)} ${n === 1 ? "category" : "categories"}`;
}

/** "Card A earns more in 4 categories, Card B in 2, they tie in 1, your cards match or beat both in 3." */
export function winsText(h: HeadToHead, aName: string, bName: string): string {
  const parts = [`${aName} earns more in ${categories(h.aWins)}`, `${bName} in ${String(h.bWins)}`];
  if (h.ties > 0) parts.push(`they tie in ${String(h.ties)}`);
  if (h.yoursWins > 0) parts.push(`your cards match or beat both in ${String(h.yoursWins)}`);
  return `${parts.join(", ")}.`;
}

// ---- links ----

/** The Compare tab with two catalog cards side by side (`b` may be empty: pick it next). */
export function compareTwoHref(a: string, b = ""): string {
  const params = new URLSearchParams({ tab: "compare" });
  if (a) params.set("card", a);
  params.set("vs", b);
  return `/next?${params.toString()}`;
}

/** The second card on the Compare tab: null when the page compares one card. */
export function parseVs(params: { get(name: string): string | null }): string | null {
  const vs = params.get("vs");
  return vs === null ? null : vs.trim();
}

// ---- spending basis ----

/** Show "Use only my spending" when typical spending fills in (or the user turned it off). */
export function canUseOnlyLogged(basis: SpendingBasis, chosen: "auto" | "logged"): boolean {
  return chosen === "logged" || basis.source === "blended" || basis.source === "typical";
}

/** Where typical spending comes from, in a sentence. */
export function typicalSourceText(basis: SpendingBasis): string | null {
  if (basis.source !== "blended" && basis.source !== "typical") return null;
  const source = basis.typical_source ?? "U.S. BLS Consumer Expenditure Surveys";
  return `Typical spending is from the U.S. Bureau of Labor Statistics (source: ${source}). It lets card rates count before you have logged much.`;
}
