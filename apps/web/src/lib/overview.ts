/** Pure helpers for the Overview page: the getting-started checklist, the "use these cards"
 * picks and the timely alerts. No fetching here; the page passes in what it loaded. */

import type { components } from "@rp/api-client";

import { formatDate, formatUsd } from "@/lib/format";
import { daysText } from "@/lib/trackers";

type WalletCard = components["schemas"]["WalletCard"];
type Coverage = components["schemas"]["CoverageResponse"];
type CreditItem = components["schemas"]["CreditOverviewItem"];
type Bonus = components["schemas"]["SignupBonusResponse"];

export interface ChecklistFacts {
  /** Cards in the wallet (any status). */
  cardCount: number;
  /** Transactions ever logged. */
  transactionCount: number;
  /** Coverage has at least one category with spending to compare cards on. */
  coverageReady: boolean;
  /** The next-card planner has saved settings or a planned application. */
  planStarted: boolean;
}

export interface OnboardingStep {
  id: "cards" | "spending" | "coverage" | "next";
  title: string;
  description: string;
  href: string;
  cta: string;
  done: boolean;
}

/** The four getting-started steps, each marked done from real data. */
export function onboardingSteps(f: ChecklistFacts): OnboardingStep[] {
  return [
    {
      id: "cards",
      title: "Add your cards",
      description: "Pick the cards you carry from the catalog. No card numbers, ever.",
      href: "/wallet?add=1",
      cta: "Add cards",
      done: f.cardCount > 0,
    },
    {
      id: "spending",
      title: "Log spending",
      description: "A few purchases, by hand or from a CSV, so we can compare your cards.",
      href: "/spending",
      cta: "Log spending",
      done: f.transactionCount > 0,
    },
    {
      id: "coverage",
      title: "See your coverage",
      description: "Where your cards overlap, where they leave gaps, and which card to use.",
      href: "/coverage",
      cta: "See coverage",
      done: f.cardCount > 0 && f.coverageReady,
    },
    {
      id: "next",
      title: "Find your next card",
      description: "The card that would add the most on top of the ones you have.",
      href: "/next",
      cta: "Find it",
      done: f.planStarted,
    },
  ];
}

/** Established users (cards and spending) see their numbers instead of the checklist. */
export function isEstablished(f: Pick<ChecklistFacts, "cardCount" | "transactionCount">): boolean {
  return f.cardCount > 0 && f.transactionCount > 0;
}

export interface CardPick {
  categorySlug: string;
  categoryName: string;
  userCardId: string;
  cardName: string;
  /** e.g. "4x" or "3%", with the value per $1 in cents. */
  multiplier: string;
  centsPerDollar: string;
  spendCents: number;
}

/** The card to use in your biggest categories, biggest first (then other covered ones). */
export function cardPicks(coverage: Coverage, limit = 4): CardPick[] {
  const bySlug = new Map(coverage.categories.map((c) => [c.category.slug, c]));
  const ordered = [
    ...coverage.top.map((slug) => bySlug.get(slug)),
    ...coverage.categories.filter((c) => !coverage.top.includes(c.category.slug)),
  ];
  const picks: CardPick[] = [];
  for (const c of ordered) {
    const best = c?.cards[0];
    if (!c || !best || c.gap) continue;
    picks.push({
      categorySlug: c.category.slug,
      categoryName: c.category.name,
      userCardId: best.user_card_id,
      cardName: best.name,
      multiplier: best.multiplier,
      centsPerDollar: best.cents_per_dollar,
      spendCents: c.spend_cents,
    });
    if (picks.length >= limit) break;
  }
  return picks;
}

export interface Alert {
  id: string;
  tone: "warn" | "info";
  title: string;
  detail: string;
  href: string;
  cta: string;
  /** Days until it matters, for ordering (soonest first). */
  days: number;
}

function daysBetween(fromIso: string, toIso: string): number {
  const ms = Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

/** Open cards with a rotating quarter that's announced and not activated yet. */
export function activationAlerts(cards: WalletCard[], today: string): Alert[] {
  const alerts: Alert[] = [];
  for (const card of cards) {
    if (card.status !== "open") continue;
    for (const q of card.rotating) {
      if (q.activated || q.categories.length === 0) continue;
      if (q.activation_deadline && q.activation_deadline < today) continue;
      const name = card.nickname ?? card.card.name;
      const deadline = q.activation_deadline ? ` by ${formatDate(q.activation_deadline)}` : "";
      alerts.push({
        id: `activate-${card.id}-${q.year}-${q.quarter}`,
        tone: q.current ? "warn" : "info",
        title: `Activate Q${q.quarter} on ${name}`,
        detail: `${q.categories.join(", ")}. Activate with the issuer${deadline}, then mark it here.`,
        href: `/wallet/${card.id}`,
        cta: "Mark activated",
        days: q.activation_deadline
          ? daysBetween(today, q.activation_deadline)
          : q.current
            ? 0
            : 90,
      });
    }
  }
  return alerts;
}

/**
 * Statement credits with money left that reset within two weeks: one alert per card and
 * reset date, so a card with several monthly credits reads as one line.
 */
export function creditAlerts(items: CreditItem[]): Alert[] {
  const groups = new Map<string, CreditItem[]>();
  for (const i of items) {
    if (!i.resets_soon || i.locked || i.left_cents <= 0) continue;
    const key = `${i.card.id}|${i.next_reset}`;
    groups.set(key, [...(groups.get(key) ?? []), i]);
  }
  return [...groups.values()].flatMap((group) => {
    const [first] = group;
    if (!first) return [];
    const card = first.card.nickname ?? first.card.name;
    const left = group.reduce((sum, i) => sum + i.left_cents, 0);
    const when = `resets ${daysText(first.days_until_reset)}`;
    return {
      id: `credit-${first.card.id}-${first.next_reset}`,
      tone: "warn" as const,
      title:
        group.length === 1
          ? `${formatUsd(left)} ${first.name} on ${card} ${when}`
          : `${formatUsd(left)} in credits on ${card} ${when}`,
      detail:
        group.length === 1
          ? `Use it before ${formatDate(first.next_reset)} or it's gone.`
          : `${group.map((i) => `${i.name} (${formatUsd(i.left_cents)})`).join(", ")}. Use them before ${formatDate(first.next_reset)} or they're gone.`,
      href: `/wallet/${first.card.id}?tab=credits`,
      cta: "Update credits",
      days: first.days_until_reset,
    };
  });
}

/** Sign-up bonuses still in play with a deadline in the next 45 days. */
export function bonusAlerts(bonuses: Bonus[]): Alert[] {
  const alerts: Alert[] = [];
  for (const b of bonuses) {
    const p = b.progress;
    if (!p || !b.offer || b.received_on) continue;
    if (p.status === "met" || p.status === "missed" || p.days_left > 45) continue;
    alerts.push({
      id: `bonus-${b.card.id}`,
      tone: p.status === "at_risk" ? "warn" : "info",
      title: `${formatUsd(p.remaining_cents)} to go for the ${b.card.nickname ?? b.card.name} bonus`,
      detail: `${p.days_left} day${p.days_left === 1 ? "" : "s"} left, until ${formatDate(b.offer.deadline_on)}.${
        p.status === "at_risk" ? " At your usual pace you'd fall short." : ""
      }`,
      href: `/wallet/${b.card.id}?tab=bonus`,
      cta: "See progress",
      days: p.days_left,
    });
  }
  return alerts;
}

/** All alerts, soonest first, warnings before tips on the same day. */
export function sortAlerts(alerts: Alert[]): Alert[] {
  return [...alerts].sort(
    (a, b) => a.days - b.days || (a.tone === b.tone ? 0 : a.tone === "warn" ? -1 : 1),
  );
}

/** Cards recent enough that a sign-up bonus may still be running (about 15 months). */
export function bonusCandidates(cards: WalletCard[], today: string): WalletCard[] {
  return cards.filter((c) => c.status === "open" && daysBetween(c.opened_on, today) <= 460);
}
