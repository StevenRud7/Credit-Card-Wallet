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
  /** Only when paying with Apple Pay. */
  applePay: boolean;
}

interface RuleIn extends RuleLike {
  id: string;
  valid_from: string | null;
  valid_to: string | null;
  apple_pay_only?: boolean;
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
export function earnLines(
  terms: Terms,
  kind: Kind,
  today: string,
  paysWithApplePay = true,
): EarnLine[] {
  const all: (RuleIn & { yours: boolean })[] = [
    ...terms.catalog_rules.filter((r) => !r.hidden).map((r) => ({ ...r, yours: false })),
    ...terms.your_rules.map((r) => ({ ...r, yours: true })),
  ];
  const rules = all.filter((r) => activeOn(r, today) && (paysWithApplePay || !r.apple_pay_only));
  // With an Apple Pay rate for everything, the plain one is for the physical card.
  const applePayBase = rules.some((r) => r.match_type === "base" && r.apple_pay_only);

  // On a tie, the merchant the card is named after (Apple on Apple Card) comes first.
  const cardName = terms.card_name.toLowerCase();
  const lines: (EarnLine & { order: number; named: boolean })[] = [];
  const merged = new Map<string, EarnLine & { order: number; named: boolean }>();
  for (const r of rules) {
    const rate = rateText(r.multiplier, kind);
    const detail = capDetail(r, kind);
    const order = r.match_type === "base" ? -1 + Number(r.multiplier) / 1000 : Number(r.multiplier);
    const applePay = Boolean(r.apple_pay_only);
    if (r.match_type === "merchant") {
      const key = `${rate}|${detail ?? ""}|${String(r.yours)}|${String(applePay)}`;
      const line = merged.get(key);
      if (line) {
        line.what = `${line.what}, ${what(r)}`;
        continue;
      }
      const named = cardName.includes(what(r).toLowerCase());
      const created = {
        key: r.id,
        rate,
        what: what(r),
        detail,
        yours: r.yours,
        applePay,
        order,
        named,
      };
      merged.set(key, created);
      lines.push(created);
      continue;
    }
    const label =
      r.match_type === "base" && applePayBase && !applePay
        ? "Everything else without Apple Pay"
        : what(r);
    lines.push({
      key: r.id,
      rate,
      what: label,
      detail,
      yours: r.yours,
      applePay,
      order,
      named: false,
    });
  }
  return lines
    .sort((a, b) => b.order - a.order || Number(b.named) - Number(a.named))
    .map((l) => ({
      key: l.key,
      rate: l.rate,
      what: l.what,
      detail: l.detail,
      yours: l.yours,
      applePay: l.applePay,
    }));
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
