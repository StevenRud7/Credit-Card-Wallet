/** Pure helpers for My cards and the card hub (/wallet/[id]). */

import type { components } from "@rp/api-client";

import { periodLabel, type RuleLike } from "@/lib/card-terms";
import { formatUsd } from "@/lib/format";

type WalletCard = components["schemas"]["WalletCard"];
type Terms = components["schemas"]["CardTermsResponse"];
type Quarter = components["schemas"]["QuarterStatus"];
type Kind = components["schemas"]["ProgramSummary"]["kind"];

export const HUB_TABS = ["overview", "fee-check", "credits", "bonus", "terms"] as const;
export type HubTab = (typeof HUB_TABS)[number];

export const HUB_TAB_LABEL: Record<HubTab, string> = {
  overview: "Overview",
  "fee-check": "Fee check",
  credits: "Credits",
  bonus: "Sign-up bonus",
  terms: "Edit terms",
};

/** A closed card has no fee to check. */
export function hubTabs(status: WalletCard["status"]): HubTab[] {
  return HUB_TABS.filter((t) => t !== "fee-check" || status === "open");
}

/** "3x" for points and miles, "3%" for cash back. */
export function rateText(multiplier: string, kind: Kind): string {
  const clean = multiplier.includes(".") ? multiplier.replace(/\.?0+$/, "") : multiplier;
  return kind === "cash" ? `${clean}%` : `${clean}x`;
}

export interface EarnLine {
  key: string;
  rate: string;
  what: string;
  detail: string | null;
  yours: boolean;
}

interface RuleIn extends RuleLike {
  id: string;
  valid_from: string | null;
  valid_to: string | null;
}

function what(rule: RuleLike): string {
  switch (rule.match_type) {
    case "base":
      return "Everything else";
    case "merchant":
      return rule.merchant?.name ?? "A merchant";
    case "portal":
      return `${rule.category ? `${rule.category.name} ` : "Travel "}booked through the card's portal`;
    case "rotating":
      return "Rotating quarterly categories";
    case "choice":
      return rule.category
        ? `Your chosen category (${rule.category.name})`
        : "A category you choose";
    case "category":
      return rule.category?.name ?? "A category";
  }
}

function capDetail(rule: RuleLike, kind: Kind): string | null {
  if (!rule.cap) return null;
  return `Up to ${formatUsd(rule.cap.amount_cents)} ${periodLabel(rule.cap.period)}, then ${rateText(rule.cap.rate_after_cap, kind)}`;
}

function activeOn(rule: RuleIn, today: string): boolean {
  return (
    (!rule.valid_from || rule.valid_from <= today) && (!rule.valid_to || rule.valid_to >= today)
  );
}

/**
 * What the card earns today, in plain words: the catalog's rules you haven't turned off
 * plus your own, best rate first and "everything else" last. Merchant rules with the same
 * rate and cap read as one line ("Netflix, Hulu").
 */
export function earnLines(terms: Terms, kind: Kind, today: string): EarnLine[] {
  const rules: (RuleIn & { yours: boolean })[] = [
    ...terms.catalog_rules.filter((r) => !r.hidden).map((r) => ({ ...r, yours: false })),
    ...terms.your_rules.map((r) => ({ ...r, yours: true })),
  ].filter((r) => activeOn(r, today));

  const lines: (EarnLine & { order: number })[] = [];
  const merged = new Map<string, EarnLine>();
  for (const r of rules) {
    const rate = rateText(r.multiplier, kind);
    const detail = capDetail(r, kind);
    const order = r.match_type === "base" ? -1 : Number(r.multiplier);
    if (r.match_type === "merchant") {
      const key = `${rate}|${detail ?? ""}|${String(r.yours)}`;
      const line = merged.get(key);
      if (line) {
        line.what = `${line.what}, ${what(r)}`;
        continue;
      }
      const created = { key: r.id, rate, what: what(r), detail, yours: r.yours, order };
      merged.set(key, created);
      lines.push(created);
      continue;
    }
    lines.push({ key: r.id, rate, what: what(r), detail, yours: r.yours, order });
  }
  return lines
    .sort((a, b) => b.order - a.order)
    .map((l) => ({ key: l.key, rate: l.rate, what: l.what, detail: l.detail, yours: l.yours }));
}

/** The current quarter, if it's announced and you haven't said you activated it. */
export function activationNeeded(card: WalletCard): Quarter | null {
  if (card.status !== "open") return null;
  return card.rotating.find((q) => q.current && !q.activated && q.categories.length > 0) ?? null;
}

/** Open cards first (newest first), then closed or changed ones. */
export function splitByStatus(cards: WalletCard[]): { open: WalletCard[]; past: WalletCard[] } {
  const newest = (a: WalletCard, b: WalletCard) => b.opened_on.localeCompare(a.opened_on);
  return {
    open: cards.filter((c) => c.status === "open").sort(newest),
    past: cards.filter((c) => c.status !== "open").sort(newest),
  };
}
