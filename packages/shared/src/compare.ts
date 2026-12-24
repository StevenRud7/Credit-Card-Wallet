/**
 * Compare: a candidate card's rates against your cards, and two candidates head to head.
 * Pure display logic over POST /recommendations/fit results (web and mobile).
 *
 * Rates come from the API per category, the same category list for every card in one
 * request: `your_best` is your best open card there (named), `verdict` says whether the
 * candidate earns more, the same or less. They don't depend on spending; `spend_cents` and
 * `gain_cents` add what it means on your spending (cap-aware).
 */
import type { components } from "@rp/api-client";

import { formatUsd } from "./format";
import { signedUsd } from "./recommendations";

export type FitResult = components["schemas"]["FitResult"];
export type CategoryRate = components["schemas"]["CategoryRate"];
export type RateCard = components["schemas"]["RateCard"];
export type SpendingBasis = components["schemas"]["SpendingBasisOut"];
export type Verdict = CategoryRate["verdict"];

/** "6" -> "6¢", "1.25" -> "1.25¢": value per $1 spent. */
export function cpd(centsPerDollar: string): string {
  return `${centsPerDollar}¢`;
}

/** "+2.5¢" / "-0.5¢" / "0¢": a rate difference per $1. */
export function signedCpd(edge: string): string {
  const n = Number(edge);
  if (n === 0) return "0¢";
  return `${n > 0 ? "+" : "-"}${String(Math.abs(n))}¢`;
}

export const VERDICT_LABEL: Record<Verdict, string> = {
  better: "Earns more",
  same: "Same as yours",
  worse: "Earns less",
};

export interface RateGroups {
  better: CategoryRate[];
  same: CategoryRate[];
  worse: CategoryRate[];
}

/** Rates split by verdict, each in the API's order (your spending first, then edge). */
export function rateGroups(rates: readonly CategoryRate[]): RateGroups {
  const groups: RateGroups = { better: [], same: [], worse: [] };
  for (const r of rates) groups[r.verdict].push(r);
  return groups;
}

/** "Earns more than your cards in 3 of 15 categories." */
export function rateSummary(result: FitResult): string {
  const { better, same, worse } = result.rate_overlap;
  const total = better + same + worse;
  if (total === 0) return "No categories to compare.";
  if (better === 0) return "Your cards already match or beat it in every category.";
  return `Earns more than your cards in ${String(better)} of ${String(total)} categories.`;
}

/** Where the rate comparison says it adds nothing new (0-100, whole number). */
export function rateOverlapPct(result: FitResult): number {
  return Math.round(Number(result.rate_overlap.overlap_pct));
}

/** "Your Blue Cash Everyday" / "No card yet": who the candidate is up against. */
export function yourBestLabel(rate: CategoryRate): string {
  return rate.your_best ? rate.your_best.name : "No card yet";
}

export type GainMode = "spending" | "rate";

export interface GainBar {
  slug: string;
  category: string;
  /** Yearly dollars on your spending (mode "spending") or the rate edge per $1 ("rate"). */
  value: number;
  /** Label for the bar end: "+$84 a year" or "+3¢ per $1". */
  label: string;
  verdict: Verdict;
  /** "6¢ vs 3¢ on your Blue Cash Everyday". */
  detail: string;
}

/**
 * Bars for "Gains by category". By spending: categories where it adds or loses value on
 * your spending, biggest change first. By rate: every category where the rate differs,
 * biggest edge first. Spending mode falls back to rate mode's rows when nothing changes.
 */
export function gainBars(result: FitResult, mode: GainMode): GainBar[] {
  const detail = (r: CategoryRate) =>
    r.your_best
      ? `${cpd(r.candidate.cents_per_dollar)} vs ${cpd(r.your_best.cents_per_dollar)} on your ${r.your_best.name}`
      : `${cpd(r.candidate.cents_per_dollar)} (no card yet)`;
  if (mode === "spending") {
    const rows = result.rates.filter((r) => r.gain_cents !== 0);
    if (rows.length > 0) {
      return rows
        .map((r) => ({
          slug: r.category.slug,
          category: r.category.name,
          value: r.gain_cents / 100,
          label: `${signedUsd(r.gain_cents)} a year`,
          verdict: r.verdict,
          detail: detail(r),
        }))
        .sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
    }
  }
  return result.rates
    .filter((r) => r.verdict !== "same")
    .map((r) => ({
      slug: r.category.slug,
      category: r.category.name,
      value: Number(r.edge_cents_per_dollar),
      label: `${signedCpd(r.edge_cents_per_dollar)} per $1`,
      verdict: r.verdict,
      detail: detail(r),
    }))
    .sort((a, b) => b.value - a.value);
}

/** True when the spending behind the values has any real purchases or entered amounts. */
export function hasSpendingGains(result: FitResult): boolean {
  return result.rates.some((r) => r.gain_cents !== 0);
}

/** A plain sentence about which spending the values use. */
export function basisText(basis: SpendingBasis): string {
  const days = basis.logged_days;
  switch (basis.source) {
    case "transactions":
      return "Based on your last 12 months of spending.";
    case "profile":
      return "Based on the yearly amounts you entered.";
    case "typical":
      return "You haven't logged spending yet, so values use typical U.S. household spending.";
    case "blended":
      return `Based on ${String(days)} ${days === 1 ? "day" : "days"} of your spending plus typical U.S. household spending, until you've logged ${String(basis.full_confidence_days)} days.`;
  }
}

// ---- two cards head to head ----

export type Winner = "a" | "b" | "tie" | "yours";

export interface HeadToHeadRow {
  slug: string;
  category: string;
  spendCents: number;
  a: RateCard;
  b: RateCard;
  yourBest: RateCard | null;
  /** The best of the two here, or "yours" when your card matches or beats both (adding either gains nothing). */
  winner: Winner;
  gainACents: number;
  gainBCents: number;
}

export interface HeadToHead {
  rows: HeadToHeadRow[];
  aWins: number;
  bWins: number;
  ties: number;
  yoursWins: number;
  /** A's steady-state net minus B's, per year. */
  netDiffCents: number;
  firstYearDiffCents: number;
  /** "Card A adds $40 a year more than Card B for your spending, after fees." */
  verdict: string;
}

const TOLERANCE = 0.05;

function best(a: number, b: number, mine: number | null): Winner {
  const top = Math.max(a, b);
  if (mine !== null && mine >= top - TOLERANCE) return "yours";
  if (Math.abs(a - b) <= TOLERANCE) return "tie";
  return a > b ? "a" : "b";
}

/**
 * Two fit results from ONE request (same categories, same order) lined up per category.
 * Throws if they weren't: the rows wouldn't match.
 */
export function headToHead(a: FitResult, b: FitResult): HeadToHead {
  const bBySlug = new Map(b.rates.map((r) => [r.category.slug, r]));
  const rows: HeadToHeadRow[] = [];
  for (const ra of a.rates) {
    const rb = bBySlug.get(ra.category.slug);
    if (!rb) throw new Error(`${ra.category.slug} is missing from ${b.card.name}'s rates`);
    const mine = ra.your_best ? Number(ra.your_best.cents_per_dollar) : null;
    rows.push({
      slug: ra.category.slug,
      category: ra.category.name,
      spendCents: ra.spend_cents,
      a: ra.candidate,
      b: rb.candidate,
      yourBest: ra.your_best,
      winner: best(
        Number(ra.candidate.cents_per_dollar),
        Number(rb.candidate.cents_per_dollar),
        mine,
      ),
      gainACents: ra.gain_cents,
      gainBCents: rb.gain_cents,
    });
  }
  const count = (w: Winner) => rows.filter((r) => r.winner === w).length;
  const netDiff = a.steady_state_net_cents - b.steady_state_net_cents;
  const firstDiff = a.first_year_net_cents - b.first_year_net_cents;
  let verdict: string;
  if (netDiff === 0) {
    verdict = `${a.card.name} and ${b.card.name} add the same yearly value for your spending, after fees.`;
  } else {
    const [more, less] = netDiff > 0 ? [a, b] : [b, a];
    verdict = `${more.card.name} adds ${formatUsd(Math.abs(netDiff))} a year more than ${less.card.name} for your spending, after fees.`;
  }
  return {
    rows,
    aWins: count("a"),
    bWins: count("b"),
    ties: count("tie"),
    yoursWins: count("yours"),
    netDiffCents: netDiff,
    firstYearDiffCents: firstDiff,
    verdict,
  };
}
