/** Display helpers for the fee check, credits and sign-up bonus trackers. */

export type BonusStatus = "met" | "on_track" | "at_risk" | "missed";

export const BONUS_STATUS_LABEL: Record<BonusStatus, string> = {
  met: "Minimum spend met",
  on_track: "On track",
  at_risk: "At risk",
  missed: "Missed",
};

export type CreditFrequency = "monthly" | "quarterly" | "semiannual" | "annual" | "every_n_years";

export function frequencyText(frequency: CreditFrequency, everyNYears: number | null): string {
  switch (frequency) {
    case "monthly":
      return "a month";
    case "quarterly":
      return "a quarter";
    case "semiannual":
      return "every six months";
    case "annual":
      return "a year";
    case "every_n_years":
      return `every ${String(everyNYears ?? 1)} years`;
  }
}

/** Whole percent of `part` in `whole`, clamped to 0-100 (0 when whole is 0). */
export function percentOf(part: number, whole: number): number {
  if (whole <= 0) return part > 0 ? 100 : 0;
  return Math.min(100, Math.max(0, Math.round((part / whole) * 100)));
}

/** "today", "tomorrow", "in 5 days". */
export function daysText(days: number): string {
  if (days <= 0) return "today";
  if (days === 1) return "tomorrow";
  return `in ${String(days)} days`;
}

/** Signed money for "net" figures: "+$12.00" / "-$3.50". */
export function signedUsd(cents: number, format: (c: number) => string): string {
  return cents < 0 ? `-${format(-cents)}` : `+${format(cents)}`;
}
