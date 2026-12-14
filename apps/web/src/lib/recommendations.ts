import type { components } from "@rp/api-client";
import { useEffect, useState } from "react";

import { formatUsd, parseDollarsToCents } from "@/lib/format";

export type FitResult = components["schemas"]["FitResult"];
export type CategoryShare = components["schemas"]["CategoryShare"];
export type FitRequest = components["schemas"]["FitRequest"];
export type WhatIfRequest = components["schemas"]["WhatIfRequest"];

/** "+$12.00" / "-$3.50" / "$0.00": a yearly change in value. */
export function signedUsd(cents: number): string {
  if (cents === 0) return formatUsd(0);
  return `${cents > 0 ? "+" : "-"}${formatUsd(Math.abs(cents))}`;
}

/** Value earned per dollar spent, as cents with one decimal ("3.8¢"); null with no spend. */
export function centsPerDollar(valueCents: number, spendCents: number): string | null {
  if (spendCents <= 0) return null;
  return `${((valueCents * 100) / spendCents).toFixed(1)}¢`;
}

/** A whole-number percent of `part` in `whole` (0 when there's nothing). */
export function sharePct(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.round((part * 100) / whole);
}

export interface OverlapSplit {
  /** Spending where the candidate beats the current best card. */
  wonCents: number;
  /** Spending your current cards already handle as well or better. */
  keptCents: number;
  totalCents: number;
  /** Categories where the candidate wins anything, largest win first. */
  newCategories: CategoryShare[];
  /** Categories the candidate never wins. */
  coveredCategories: CategoryShare[];
}

/** Split a fit's categories into what the candidate adds and what it overlaps. */
export function overlapSplit(categories: readonly CategoryShare[]): OverlapSplit {
  let won = 0;
  let total = 0;
  const added: CategoryShare[] = [];
  const covered: CategoryShare[] = [];
  for (const c of categories) {
    if (c.spend_cents <= 0) continue;
    total += c.spend_cents;
    won += c.won_cents;
    (c.won_cents > 0 ? added : covered).push(c);
  }
  added.sort((a, b) => b.won_cents - a.won_cents);
  return {
    wonCents: won,
    keptCents: total - won,
    totalCents: total,
    newCategories: added,
    coveredCategories: covered,
  };
}

/** One editable profile row: a category slug and the dollars typed for it. */
export interface ProfileRow {
  category: string;
  dollars: string;
}

/**
 * Profile rows -> `{category: yearly cents}` for the API. Blank amounts are skipped;
 * a bad amount or repeated category returns an error message instead.
 */
export function profileFromRows(
  rows: readonly ProfileRow[],
): { profile: Record<string, number> } | { error: string } {
  const profile: Record<string, number> = {};
  for (const row of rows) {
    if (!row.category || !row.dollars.trim()) continue;
    const cents = parseDollarsToCents(row.dollars);
    if (cents === null) return { error: `"${row.dollars}" isn't a dollar amount.` };
    if (row.category in profile) return { error: "Each category can only appear once." };
    profile[row.category] = cents;
  }
  if (Object.keys(profile).length === 0) return { error: "Add yearly spending for a category." };
  return { profile };
}

/** `value`, but only after it has stopped changing for `delayMs` (live what-if updates). */
export function useDebouncedValue<T>(value: T, delayMs = 300): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => {
      setSettled(value);
    }, delayMs);
    return () => {
      clearTimeout(timer);
    };
  }, [value, delayMs]);
  return settled;
}

/** Toggle a value in a list, keeping order (what-if add/remove chips). */
export function toggle<T>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

export const SHARING_SCOPE: Record<components["schemas"]["HouseholdSharing"]["scope"], string> = {
  none: "Can't be moved to anyone else",
  authorized_users: "Only to authorized users on your account",
  household: "To a household member",
  anyone: "To anyone",
};

export const CONFIDENCE: Record<components["schemas"]["IssuerRuleSummary"]["confidence"], string> =
  {
    official: "Issuer's own terms",
    widely_reported: "Widely reported",
    anecdotal: "Anecdotal",
  };
