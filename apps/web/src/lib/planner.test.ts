import { describe, expect, it } from "vitest";

import {
  draftFromProfile,
  monthLabel,
  newCardsText,
  notNow,
  picks,
  profileBody,
  type Plan,
  type PlanCandidate,
  type ProfileDraft,
} from "@/lib/planner";

const DRAFT: ProfileDraft = {
  scoreRange: "740-799",
  loanType: "",
  loanDate: "",
  pauseMonths: "6",
  maxPerYear: "4",
  spacingDays: "90",
};

function candidate(slug: string): PlanCandidate {
  return {
    card: {
      slug,
      name: slug,
      issuer: "Bank",
      color: "#123456",
      annual_fee_cents: 0,
      last_verified_on: null,
    },
    status: "allowed",
    clears_on: null,
    bonus_clears_on: null,
    value_cents: 100,
    bonus_reachable: null,
    planned_on: null,
    why_not_now: [],
    cautions: [],
    blocks: [],
    bonus_blocks: [],
  };
}

describe("planner helpers", () => {
  it("labels months without timezone drift", () => {
    expect(monthLabel("2027-03-01")).toBe("Mar 2027");
    expect(monthLabel("2027-12-01", "long")).toBe("December 2027");
  });

  it("builds the profile body and checks it like the API", () => {
    const ok = profileBody(DRAFT);
    expect(ok).toEqual({
      ok: true,
      body: {
        score_range: "740-799",
        loan_type: null,
        loan_date: null,
        pause_months: 6,
        max_new_per_year: 4,
        spacing_days: 90,
      },
    });
    expect(profileBody({ ...DRAFT, loanType: "mortgage" })).toEqual({
      ok: false,
      error: "Give both the loan type and its date, or neither.",
    });
    expect(profileBody({ ...DRAFT, pauseMonths: "25" }).ok).toBe(false);
    expect(profileBody({ ...DRAFT, spacingDays: "1.5" }).ok).toBe(false);
    expect(profileBody({ ...DRAFT, maxPerYear: "-1" }).ok).toBe(false);
  });

  it("round-trips a saved profile into the form", () => {
    const draft = draftFromProfile({
      member: { id: "m", name: "Me" },
      score_range: "unknown",
      loan_type: "auto",
      loan_date: "2027-05-20",
      pause_months: 3,
      max_new_per_year: 2,
      spacing_days: 120,
      saved: true,
    });
    expect(draft).toEqual({
      scoreRange: "unknown",
      loanType: "auto",
      loanDate: "2027-05-20",
      pauseMonths: "3",
      maxPerYear: "2",
      spacingDays: "120",
    });
  });

  it("lists picks in order and the other candidates", () => {
    const pick = (slug: string) => ({
      card: candidate(slug).card,
      apply_on: "2027-01-05",
      value_cents: 100,
      marginal_rewards_cents: 100,
      annual_fee_cents: 0,
      first_year_fee_cents: 0,
      benefits_cents: 0,
      bonus_cents: 0,
      bonus_reachable: null,
      why: [],
      cautions: [],
    });
    const month = (m: string, slug: string | null) => ({
      month: m,
      status: slug ? ("pick" as const) : ("spacing" as const),
      opens_on: m,
      pick: slug ? pick(slug) : null,
      notes: [],
      candidates: [],
    });
    const plan = {
      months: [month("2027-01-01", "a"), month("2027-02-01", null), month("2027-03-01", "b")],
      candidates: [candidate("a"), candidate("b"), candidate("c")],
    } as unknown as Plan;
    expect(picks(plan).map((p) => [p.month, p.pick.card.slug])).toEqual([
      ["2027-01-01", "a"],
      ["2027-03-01", "b"],
    ]);
    expect(notNow(plan).map((c) => c.card.slug)).toEqual(["b", "c"]);
  });

  it("counts new cards in words", () => {
    expect(newCardsText(1)).toBe("1 new card in the last 24 months");
    expect(newCardsText(5)).toBe("5 new cards in the last 24 months");
  });
});
