import type { components } from "@rp/api-client";

export type Coverage = components["schemas"]["CoverageResponse"];
export type CoverageCategory = components["schemas"]["CategoryCoverage"];
export type CoverageCard = components["schemas"]["CoverageCard"];
export type CardCategoryValue = components["schemas"]["CardCategoryValue"];

export const COVERAGE_KEY = ["transactions", "coverage"] as const;

/** How a category is covered, in the order the page explains it. */
export type RowStatus = "gap" | "overlap" | "covered";

export interface MatrixCell {
  cardId: string;
  /** Cents per $1 as the API sends it ("4.5"). */
  rate: string;
  /** The single best card here (not shared). */
  best: boolean;
  /** One of two or more cards that are (about) equally good here. */
  tie: boolean;
  /** Only the card's everywhere rate applies. */
  baseOnly: boolean;
  reasons: string[];
}

export interface MatrixRow {
  slug: string;
  name: string;
  spendCents: number;
  /** One cell per card, in the column order of `Coverage.cards` (null: not ranked). */
  cells: (MatrixCell | null)[];
  best: CardCategoryValue | null;
  runnerUp: CardCategoryValue | null;
  /** Every leader when cards tie (best first). */
  leaders: CardCategoryValue[];
  status: RowStatus;
  /** The best card earns its everywhere rate here: "via your catch-all card". */
  catchAll: boolean;
  gainCents: number;
  gainPerDollar: string;
}

/** "4.5" -> "4.5¢". */
export function rateText(rate: string): string {
  return `${rate}¢`;
}

/** One row per category (most spending first, as the API orders them). */
export function coverageRows(data: Coverage): MatrixRow[] {
  return data.categories.map((row) => {
    const byId = new Map(row.cards.map((c) => [c.user_card_id, c]));
    const leaderIds = new Set(row.leaders);
    const tie = row.overlap;
    const best = row.cards[0] ?? null;
    const status: RowStatus = row.gap ? "gap" : tie ? "overlap" : "covered";
    return {
      slug: row.category.slug,
      name: row.category.name,
      spendCents: row.spend_cents,
      cells: data.cards.map((card) => {
        const v = byId.get(card.id);
        if (!v) return null;
        const leads = leaderIds.has(v.user_card_id);
        return {
          cardId: card.id,
          rate: v.cents_per_dollar,
          best: leads && !tie && !row.gap,
          tie: leads && tie && !row.gap,
          baseOnly: v.base_only,
          reasons: v.reasons,
        };
      }),
      best,
      runnerUp: row.runner_up_id ? (byId.get(row.runner_up_id) ?? null) : null,
      leaders: row.cards.filter((c) => leaderIds.has(c.user_card_id)),
      status,
      catchAll: best !== null && best.base_only && !row.gap,
      gainCents: row.gain_cents,
      gainPerDollar: row.gain_cents_per_dollar,
    };
  });
}

export const COLLAPSED_ROWS = 8;

/**
 * The rows to show before "Show all": the categories you spend in, or (with no spending
 * yet) the first `COLLAPSED_ROWS`. `hidden` counts the rest.
 */
export function visibleRows(
  rows: readonly MatrixRow[],
  showAll: boolean,
): { rows: MatrixRow[]; hidden: number } {
  if (showAll) return { rows: [...rows], hidden: 0 };
  const spent = rows.filter((r) => r.spendCents > 0);
  const shown = spent.length > 0 ? spent : rows.slice(0, COLLAPSED_ROWS);
  return { rows: shown, hidden: rows.length - shown.length };
}

export function hasSpending(data: Coverage): boolean {
  return data.categories.some((c) => c.spend_cents > 0);
}

export interface OverlapGroup {
  /** Leader card ids, in wallet column order. */
  cardIds: string[];
  cardNames: string[];
  categories: string[];
  spendCents: number;
  /** Every card earns only its everywhere rate in these categories. */
  catchAllOnly: boolean;
}

/**
 * Overlapping categories grouped by the cards that tie, most spending first (two
 * catch-all cards tie almost everywhere: one group, not a dozen lines).
 */
export function overlapGroups(data: Coverage): OverlapGroup[] {
  const order = new Map(data.cards.map((c, i) => [c.id, i]));
  const groups = new Map<string, OverlapGroup>();
  for (const row of data.categories) {
    if (!row.overlap || row.gap) continue;
    const leaders = row.cards
      .filter((c) => row.leaders.includes(c.user_card_id))
      .sort((a, b) => (order.get(a.user_card_id) ?? 0) - (order.get(b.user_card_id) ?? 0));
    const key = leaders.map((c) => c.user_card_id).join("|");
    const group = groups.get(key) ?? {
      cardIds: leaders.map((c) => c.user_card_id),
      cardNames: leaders.map((c) => c.name),
      categories: [],
      spendCents: 0,
      catchAllOnly: true,
    };
    group.categories.push(row.category.name);
    group.spendCents += row.spend_cents;
    group.catchAllOnly &&= leaders.every((c) => c.base_only);
    groups.set(key, group);
  }
  return [...groups.values()].sort(
    (a, b) => b.spendCents - a.spendCents || b.categories.length - a.categories.length,
  );
}

/** Cards that lead no category, the ones with a fee first. */
export function neverWins(data: Coverage): Coverage["redundant"] {
  return [...data.redundant].sort((a, b) => b.annual_fee_cents - a.annual_fee_cents);
}

/** "A", "A and B", "A, B and C", "A, B, C and 4 more". */
export function listing(items: readonly string[], most = 3): string {
  if (items.length > most)
    return `${items.slice(0, most).join(", ")} and ${items.length - most} more`;
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1] ?? ""}`;
}
