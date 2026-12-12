"use client";

import { unwrap, type CatalogCard, type CreditSummary, type EarnSummary } from "@rp/api-client";
import { useQuery } from "@tanstack/react-query";

import { GenericCard } from "@/components/generic-card";
import { LastVerifiedBadge } from "@/components/last-verified-badge";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { formatDate, formatUsd } from "@/lib/format";

type Earn = EarnSummary;
type Credit = CreditSummary;

const CAP_PERIOD: Record<NonNullable<Earn["cap_period"]>, string> = {
  month: "month",
  quarter: "quarter",
  calendar_year: "calendar year",
  cardmember_year: "cardmember year",
};

const FREQUENCY: Record<Credit["frequency"], string> = {
  monthly: "each month",
  quarterly: "each quarter",
  semiannual: "every 6 months",
  annual: "each year",
  every_n_years: "every few years",
};

export function rate(multiplier: string, kind: CatalogCard["program"]["kind"]): string {
  return kind === "cash" ? `${multiplier}%` : `${multiplier}x`;
}

export function earnLabel(e: Earn): string {
  const target = e.category ?? e.merchant ?? "Purchases";
  switch (e.match_type) {
    case "base":
      return "Everything else";
    case "portal":
      return `${target} booked through the issuer's travel portal`;
    case "rotating":
      return "Rotating quarterly categories (activate each quarter)";
    case "choice":
      return "A category you choose";
    default:
      return target;
  }
}

export interface EarnLine {
  key: string;
  earn: Earn;
  label: string;
}

/** Merchant rules with the same rate and terms read as one line ("3x Netflix, Hulu, ..."). */
export function earnLines(earn: Earn[]): EarnLine[] {
  const lines: EarnLine[] = [];
  const merged = new Map<string, EarnLine>();
  earn.forEach((e, i) => {
    if (e.match_type === "merchant" && e.merchant) {
      const key = `${e.multiplier}|${e.notes ?? ""}|${e.cap_cents ?? ""}`;
      const line = merged.get(key);
      if (line) {
        line.label = `${line.label}, ${e.merchant}`;
        return;
      }
      const created = { key: `m${i}`, earn: e, label: e.merchant };
      merged.set(key, created);
      lines.push(created);
      return;
    }
    lines.push({ key: `e${i}`, earn: e, label: earnLabel(e) });
  });
  return lines;
}

function capText(e: Earn, kind: CatalogCard["program"]["kind"]): string | null {
  if (e.cap_cents == null || e.cap_period == null) return null;
  const after = e.rate_after_cap == null ? "" : `, then ${rate(e.rate_after_cap, kind)}`;
  return `on up to ${formatUsd(e.cap_cents)} per ${CAP_PERIOD[e.cap_period]}${after}`;
}

function creditText(c: Credit): string {
  const every =
    c.frequency === "every_n_years" && c.every_n_years
      ? `every ${c.every_n_years} years`
      : FREQUENCY[c.frequency];
  return `${formatUsd(c.amount_cents)} ${every}${c.enrollment_required ? " (enrollment required)" : ""}`;
}

function CatalogCardItem({ card }: { card: CatalogCard }) {
  const kind = card.program.kind;
  const bonus = card.signup_bonus;
  return (
    <li className="flex flex-col gap-3 rounded-xl border p-4">
      <GenericCard
        name={card.name}
        issuer={card.issuer}
        network={card.network}
        color={card.color}
      />
      <div className="flex flex-wrap items-center gap-2">
        <LastVerifiedBadge date={card.last_verified_on} />
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Annual fee</dt>
        <dd>{card.annual_fee_cents == null ? "Unknown" : formatUsd(card.annual_fee_cents)}</dd>
        <dt className="text-muted-foreground">Foreign fee</dt>
        <dd>{card.fx_fee_bps == null ? "Unknown" : `${card.fx_fee_bps / 100}%`}</dd>
        <dt className="text-muted-foreground">Rewards</dt>
        <dd>
          {card.program.name} (valued at {card.program.default_cpp}¢ each)
        </dd>
      </dl>
      <div>
        <h3 className="text-sm font-medium">Earning</h3>
        <ul className="mt-1 flex flex-col gap-1 text-sm">
          {earnLines(card.earn).map(({ key, earn: e, label }) => {
            const cap = capText(e, kind);
            return (
              <li key={key} title={e.notes ?? undefined}>
                <span className="font-medium tabular-nums">{rate(e.multiplier, kind)}</span> {label}
                {cap ? <span className="text-muted-foreground"> {cap}</span> : null}
              </li>
            );
          })}
        </ul>
        {card.rotating ? (
          <p className="mt-2 text-sm">
            <span className="font-medium">
              Q{card.rotating.quarter} {card.rotating.year} categories:
            </span>{" "}
            {[...card.rotating.categories, ...card.rotating.merchants].join(", ")}
            {card.rotating.activation_deadline ? (
              <span className="text-muted-foreground">
                {" "}
                (activate by {formatDate(card.rotating.activation_deadline)})
              </span>
            ) : null}
          </p>
        ) : null}
      </div>
      {card.credits.length > 0 ? (
        <div>
          <h3 className="text-sm font-medium">Credits</h3>
          <ul className="mt-1 flex flex-col gap-1 text-sm">
            {card.credits.map((c) => (
              <li key={c.name}>
                {c.name}: <span className="text-muted-foreground">{creditText(c)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {bonus ? (
        <p className="text-sm">
          <span className="font-medium">Welcome offer:</span>{" "}
          {bonus.reward_points != null
            ? `${bonus.reward_points.toLocaleString("en-US")} points`
            : formatUsd(bonus.reward_cents ?? 0)}{" "}
          after {formatUsd(bonus.min_spend_cents)} in {bonus.window_days} days
        </p>
      ) : null}
      {card.public_url ? (
        <a href={card.public_url} rel="noopener noreferrer" className="mt-auto text-sm underline">
          Issuer&apos;s card page
        </a>
      ) : null}
    </li>
  );
}

export function CatalogCardsList() {
  const query = useQuery({
    queryKey: ["catalog", "cards"],
    queryFn: () => unwrap(api.GET("/api/v1/catalog/cards")),
  });

  if (query.isPending) return <Skeleton className="h-64 w-full" />;
  if (query.isError) {
    return <p className="text-sm text-destructive">Couldn&apos;t load cards. Try again later.</p>;
  }

  const { cards, disclaimer } = query.data;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{disclaimer}</p>
      {cards.length === 0 ? (
        <p className="text-sm">No verified cards yet. Run `carddata seed` to load them.</p>
      ) : (
        <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {cards.map((card) => (
            <CatalogCardItem key={card.slug} card={card} />
          ))}
        </ul>
      )}
    </div>
  );
}
