/**
 * Pure helpers for the Plan screens (no React). The spending state mirrors the web's
 * spending-controls so fit and what-if send the same request bodies.
 */
import type { components } from "@rp/api-client";
import type { LoanType } from "@rp/shared/planner";
import { profileFromRows, type ProfileRow } from "@rp/shared/recommendations";

import type { Tone } from "@/ui/badge";

export interface SpendingState {
  source: "transactions" | "profile";
  rows: ProfileRow[];
  usagePct: number;
  /** null: the primary member. */
  memberId: string | null;
  /** Only the spending you've logged (no typical spending blended in while little is). */
  logged: boolean;
}

export const DEFAULT_SPENDING: SpendingState = {
  source: "transactions",
  rows: [
    { category: "dining", dollars: "" },
    { category: "groceries", dollars: "" },
  ],
  usagePct: 50,
  memberId: null,
  logged: false,
};

export interface SpendingInput {
  profile?: Record<string, number>;
  usage_pct: number;
  member_id?: string;
  /** "auto": blend in typical spending while little is logged (the API's default). */
  basis: "auto" | "logged";
}

/** The request fields for a spending state, or a message saying what to fix. */
export function spendingInput(state: SpendingState): SpendingInput | { error: string } {
  const base: SpendingInput = {
    basis: state.logged ? "logged" : "auto",
    usage_pct: state.usagePct,
    ...(state.memberId ? { member_id: state.memberId } : {}),
  };
  if (state.source === "transactions") return base;
  const result = profileFromRows(state.rows);
  if ("error" in result) return result;
  return { ...base, profile: result.profile };
}

/** Where the 5/24 count leaves a member: words, a tone and a sentence. */
export function fiveTwentyFour(count: number): { label: string; tone: Tone; detail: string } {
  if (count < 5) {
    const room = 5 - count;
    return {
      label: "Under 5/24",
      tone: "success",
      detail: `${room} more ${room === 1 ? "card" : "cards"} before 5/24`,
    };
  }
  return {
    label: count === 5 ? "At 5/24" : "Over 5/24",
    tone: "warning",
    detail: "Issuers with a 5/24 rule usually decline new cards",
  };
}

/** The loan pause's title, as on the web ("Before your mortgage"). */
export function pauseTitle(loanType: LoanType | null | undefined): string {
  if (loanType === "auto") return "Before your auto loan";
  if (loanType === "other") return "Before your loan";
  return "Before your mortgage";
}

/** "YYYY-MM-DD" -> a local Date at midnight (what the native date picker shows). */
export function isoToDate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return new Date();
  return new Date(y, m - 1, d);
}

/** A local Date -> "YYYY-MM-DD" (calendar date, no timezone drift). */
export function dateToIso(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** The calendar date `months` after `iso` (clamped to the month's last day). */
export function addMonths(iso: string, months: number): string {
  const start = isoToDate(iso);
  const target = new Date(start.getFullYear(), start.getMonth() + months, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(start.getDate(), last));
  return dateToIso(target);
}

type CategoryShare = components["schemas"]["CategoryShare"];

/** Rank fit results by yearly net after the fee, or by first-year net. Ties by name. */
export function rankFits<
  T extends {
    card: { name: string };
    steady_state_net_cents: number;
    first_year_net_cents: number;
  },
>(results: readonly T[], by: "yearly" | "first"): T[] {
  const value = (r: T) => (by === "yearly" ? r.steady_state_net_cents : r.first_year_net_cents);
  return [...results].sort((a, b) => value(b) - value(a) || a.card.name.localeCompare(b.card.name));
}

/** Categories where a fit changes anything, largest gain first. */
export function gainRows(categories: readonly CategoryShare[]): CategoryShare[] {
  return categories.filter((c) => c.gain_cents !== 0).sort((a, b) => b.gain_cents - a.gain_cents);
}
