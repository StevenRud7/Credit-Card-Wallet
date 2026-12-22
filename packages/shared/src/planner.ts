import type { components } from "@rp/api-client";

export type Plan = components["schemas"]["PlanResponse"];
export type PlanMonth = components["schemas"]["MonthOut"];
export type PlanCandidate = components["schemas"]["CandidateOut"];
export type PlannerProfile = components["schemas"]["PlannerProfile"];
export type PlannerProfileIn = components["schemas"]["PlannerProfileIn"];
export type ScoreRange = PlannerProfileIn["score_range"];
export type LoanType = NonNullable<PlannerProfileIn["loan_type"]>;

export const PLANNER_KEY = ["planner"] as const;
export const HOUSEHOLD_KEY = ["household", "members"] as const;

export const MONTH_STATUS_LABEL: Record<PlanMonth["status"], string> = {
  pick: "Apply",
  no_pick: "Nothing worth it",
  spacing: "Spacing",
  yearly_limit: "Yearly limit",
  loan_pause: "Loan pause",
};

export const RULE_STATUS_LABEL: Record<PlanCandidate["status"], string> = {
  allowed: "Allowed now",
  bonus_ineligible: "No bonus now",
  blocked: "Blocked now",
};

export const SCORE_RANGES: { value: ScoreRange; label: string }[] = [
  { value: "unknown", label: "I'd rather not say" },
  { value: "<580", label: "Below 580" },
  { value: "580-669", label: "580–669" },
  { value: "670-739", label: "670–739" },
  { value: "740-799", label: "740–799" },
  { value: "800+", label: "800 or higher" },
];

export const LOAN_TYPES: { value: LoanType; label: string }[] = [
  { value: "mortgage", label: "Mortgage" },
  { value: "auto", label: "Auto loan" },
  { value: "other", label: "Other loan" },
];

/** "2027-03-01" -> "Mar 2027" (calendar dates, no timezone drift). */
export function monthLabel(isoDate: string, style: "short" | "long" = "short"): string {
  const [y, m] = isoDate.split("-").map(Number);
  if (y === undefined || m === undefined) return isoDate;
  return new Intl.DateTimeFormat("en-US", {
    month: style,
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, 1)));
}

export interface ProfileDraft {
  scoreRange: ScoreRange;
  loanType: LoanType | "";
  loanDate: string;
  pauseMonths: string;
  maxPerYear: string;
  spacingDays: string;
}

function wholeNumber(text: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const n = Number(text.trim());
  return n >= min && n <= max ? n : null;
}

/** The profile body, or a plain-language problem (mirrors the API's checks). */
export function profileBody(
  d: ProfileDraft,
): { ok: true; body: PlannerProfileIn } | { ok: false; error: string } {
  const pause = wholeNumber(d.pauseMonths, 0, 24);
  const perYear = wholeNumber(d.maxPerYear, 0, 24);
  const spacing = wholeNumber(d.spacingDays, 0, 365);
  if (pause === null) return { ok: false, error: "Pause: a whole number of months, 0 to 24." };
  if (perYear === null) return { ok: false, error: "New cards a year: a whole number, 0 to 24." };
  if (spacing === null) return { ok: false, error: "Spacing: a whole number of days, 0 to 365." };
  if ((d.loanType === "") !== (d.loanDate === "")) {
    return { ok: false, error: "Give both the loan type and its date, or neither." };
  }
  return {
    ok: true,
    body: {
      score_range: d.scoreRange,
      loan_type: d.loanType === "" ? null : d.loanType,
      loan_date: d.loanDate === "" ? null : d.loanDate,
      pause_months: pause,
      max_new_per_year: perYear,
      spacing_days: spacing,
    },
  };
}

export function draftFromProfile(p: PlannerProfile): ProfileDraft {
  return {
    scoreRange: p.score_range,
    loanType: p.loan_type ?? "",
    loanDate: p.loan_date ?? "",
    pauseMonths: String(p.pause_months),
    maxPerYear: String(p.max_new_per_year),
    spacingDays: String(p.spacing_days),
  };
}

/** The plan's picks in order, with their month. */
export function picks(plan: Plan): { month: string; pick: NonNullable<PlanMonth["pick"]> }[] {
  return plan.months.flatMap((m) => (m.pick ? [{ month: m.month, pick: m.pick }] : []));
}

/** Candidates that aren't the first month's pick, most valuable first (as the API sends). */
export function notNow(plan: Plan): PlanCandidate[] {
  const first = plan.months[0]?.pick?.card.slug;
  return plan.candidates.filter((c) => c.card.slug !== first);
}

/** "5 of 24 months" style count for the 24-month new-card number. */
export function newCardsText(count: number): string {
  return `${count} new ${count === 1 ? "card" : "cards"} in the last 24 months`;
}
