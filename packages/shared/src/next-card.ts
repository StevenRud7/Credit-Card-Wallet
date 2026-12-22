import type { CatalogCard, components } from "@rp/api-client";

type Category = components["schemas"]["CategoryInfo"];

/** The Next card tabs, in order (`?tab=`; the first is the default). */
export const NEXT_TABS = ["recommended", "compare", "what-if", "browse"] as const;
export type NextTab = (typeof NEXT_TABS)[number];
export const DEFAULT_NEXT_TAB: NextTab = "recommended";

export interface NextQuery {
  tab: NextTab;
  /** Compare: the catalog card to compare (`?card=`). */
  card: string;
  /** Compare: a category to suggest cards for (`?category=`, e.g. from a coverage gap). */
  category: string;
}

function isTab(value: string): value is NextTab {
  return (NEXT_TABS as readonly string[]).includes(value);
}

/** Read the Next card page's query. A card or category alone means the Compare tab. */
export function parseNextQuery(params: { get(name: string): string | null }): NextQuery {
  const raw = params.get("tab");
  const card = params.get("card")?.trim() ?? "";
  const category = params.get("category")?.trim() ?? "";
  const tab: NextTab =
    raw !== null && isTab(raw) ? raw : card || category ? "compare" : DEFAULT_NEXT_TAB;
  return { tab, card, category };
}

/** A link into the Next card page: `nextHref({ tab: "compare", card: "x" })`. */
export function nextHref(query: Partial<NextQuery> & { add?: string }): string {
  const params = new URLSearchParams();
  const tab = query.tab ?? DEFAULT_NEXT_TAB;
  if (tab !== DEFAULT_NEXT_TAB) params.set("tab", tab);
  if (query.card) params.set("card", query.card);
  if (query.category) params.set("category", query.category);
  if (query.add) params.set("add", query.add);
  const qs = params.toString();
  return qs ? `/next?${qs}` : "/next";
}

/** Compare one catalog card with your wallet. */
export function compareHref(cardSlug: string): string {
  return nextHref({ tab: "compare", card: cardSlug });
}

/** Look for a card that covers a category your wallet doesn't. */
export function findCardHref(categorySlug: string): string {
  return nextHref({ tab: "compare", category: categorySlug });
}

/**
 * The catalog's best earn rate for a category, in cents per $1 at the program's default
 * point value: a category rule for the category (or its parent, e.g. Travel for Airfare),
 * else the card's everywhere rate. Portal, merchant, rotating and choice rules don't count
 * (they don't apply to every purchase in the category). `null` when the card lists none.
 */
export function categoryCentsPerDollar(
  card: Pick<CatalogCard, "earn" | "program">,
  names: readonly string[],
): number | null {
  const wanted = new Set(names.map((n) => n.toLowerCase()));
  const cpp = Number(card.program.default_cpp);
  let best: number | null = null;
  let base: number | null = null;
  for (const e of card.earn) {
    const value = Number(e.multiplier) * cpp;
    if (e.match_type === "base") base = Math.max(base ?? 0, value);
    else if (e.match_type === "category" && e.category && wanted.has(e.category.toLowerCase())) {
      best = Math.max(best ?? 0, value);
    }
  }
  return best ?? base;
}

export interface Suggestion {
  card: CatalogCard;
  /** Cents per $1, rounded to 0.1 for display. */
  centsPerDollar: number;
  /** Earned by a rule for this category (not only the everywhere rate). */
  bonus: boolean;
}

/**
 * Catalog cards that earn the most in a category (excluding cards you hold), best first.
 * Ties go to the lower annual fee, then the name.
 */
export function suggestForCategory(
  cards: readonly CatalogCard[],
  categorySlug: string,
  categories: readonly Category[],
  { exclude = [], limit = 6 }: { exclude?: readonly string[]; limit?: number } = {},
): Suggestion[] {
  const category = categories.find((c) => c.slug === categorySlug);
  if (!category) return [];
  const parent = category.parent ? categories.find((c) => c.slug === category.parent) : undefined;
  const names = [category.name, ...(parent ? [parent.name] : [])];
  const skip = new Set(exclude);
  const out: Suggestion[] = [];
  for (const card of cards) {
    if (skip.has(card.slug) || card.status !== "available") continue;
    const value = categoryCentsPerDollar(card, names);
    if (value === null || value <= 0) continue;
    const base = categoryCentsPerDollar(
      { ...card, earn: card.earn.filter((e) => e.match_type === "base") },
      names,
    );
    out.push({
      card,
      centsPerDollar: Math.round(value * 10) / 10,
      bonus: base === null || value > base,
    });
  }
  out.sort(
    (a, b) =>
      b.centsPerDollar - a.centsPerDollar ||
      (a.card.annual_fee_cents ?? 0) - (b.card.annual_fee_cents ?? 0) ||
      a.card.name.localeCompare(b.card.name),
  );
  return out.slice(0, limit);
}

/** Cards whose name or issuer contains every word typed (case-insensitive). */
export function searchCards<T extends Pick<CatalogCard, "name" | "issuer">>(
  cards: readonly T[],
  text: string,
  limit = 8,
): T[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return cards
    .filter((c) => {
      const hay = `${c.name} ${c.issuer}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    })
    .slice(0, limit);
}
