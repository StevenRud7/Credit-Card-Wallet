"use client";

import { unwrap, type components } from "@rp/api-client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronDown, Store } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";

import { CardSwatch } from "@/components/card-swatch";
import { MerchantInput, type MerchantInfo } from "@/components/merchant-input";
import { SELECT_CLASS } from "@/components/spending-controls";
import { Button } from "@/components/ui/button";
import { InlineNotice } from "@/components/ui/inline-notice";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ErrorBlock, LoadingBlock } from "@/components/ui/status-blocks";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/auth";
import type { CoverageCard } from "@rp/shared/coverage";
import { formatDate, formatUsd, parseDollarsToCents } from "@rp/shared/format";
import { cn } from "@/lib/utils";

type Ranking = components["schemas"]["BestCardRanking"];

// Under ["transactions"]: logging spending changes cap room, so lookups refresh.
const LOOKUP_KEY = ["transactions", "best-card"] as const;

interface Target {
  merchant: string | null;
  merchantName: string;
  category: string | null;
}

const QUICK: { label: string; target: Target }[] = [
  { label: "Dining", target: { merchant: null, merchantName: "", category: "dining" } },
  { label: "Groceries", target: { merchant: null, merchantName: "", category: "groceries" } },
  { label: "Gas", target: { merchant: null, merchantName: "", category: "gas" } },
  { label: "Travel", target: { merchant: null, merchantName: "", category: "travel_general" } },
  { label: "Costco", target: { merchant: "costco", merchantName: "Costco", category: null } },
  { label: "Amazon", target: { merchant: "amazon", merchantName: "Amazon", category: null } },
];

function Swatch({
  r,
  cards,
  className,
}: {
  r: Ranking;
  cards: Map<string, CoverageCard>;
  className?: string;
}) {
  const card = cards.get(r.card.id);
  return (
    <CardSwatch
      issuer={card?.issuer ?? ""}
      color={r.card.color}
      name={card?.name ?? r.card.name}
      annualFeeCents={card?.annual_fee_cents}
      className={className}
    />
  );
}

/** Caps left, activation and picks, then the program (the engine's own reasons). */
function reasonText(r: Ranking): string {
  return [...r.reasons, r.program].join(" · ");
}

function Winner({ r, cards }: { r: Ranking; cards: Map<string, CoverageCard> }) {
  return (
    <div className="flex flex-col gap-4 rounded-xl bg-primary-soft p-4 ring-1 ring-primary/20 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-center gap-4">
        <Swatch r={r} cards={cards} className="w-14" />
        <div className="min-w-0">
          <p className="text-xs font-semibold tracking-wide text-primary uppercase">
            Use this card
          </p>
          <p className="text-base font-semibold">{r.card.nickname ?? r.card.name}</p>
          <p className="text-sm text-muted-foreground">{reasonText(r)}</p>
        </div>
      </div>
      <div className="flex items-baseline gap-2 sm:flex-col sm:items-end sm:gap-0">
        <span className="text-2xl font-semibold tabular-nums">{formatUsd(r.value_cents)}</span>
        <span className="text-xs text-muted-foreground tabular-nums">
          {r.cents_per_dollar}¢ per $1
        </span>
      </div>
    </div>
  );
}

function OtherRow({ r, cards }: { r: Ranking; cards: Map<string, CoverageCard> }) {
  return (
    <li className="flex items-center gap-3 py-3 text-sm">
      <Swatch r={r} cards={cards} />
      <div className="min-w-0 flex-1">
        <p className="font-medium">{r.card.nickname ?? r.card.name}</p>
        <p className="text-xs text-muted-foreground">{reasonText(r)}</p>
      </div>
      <div className="text-right tabular-nums">
        <p className="font-medium">{formatUsd(r.value_cents)}</p>
        <p className="text-xs text-muted-foreground">{r.cents_per_dollar}¢ per $1</p>
      </div>
    </li>
  );
}

/**
 * "Which card for…?": a merchant search or a quick pick, ranked across your cards with
 * the engine's reasons (cap room left, activation, picks). Amount, category and portal
 * booking sit under "More options".
 */
export function BestCardLookup({ cards = [] }: { cards?: readonly CoverageCard[] }) {
  const [merchantText, setMerchantText] = useState("");
  const [target, setTarget] = useState<Target | null>(null);
  const [categoryOverride, setCategoryOverride] = useState("");
  const [amountText, setAmountText] = useState("100.00");
  const [portal, setPortal] = useState(false);
  const [more, setMore] = useState(false);
  const moreId = useId();
  const byId = new Map(cards.map((c) => [c.id, c]));

  const categories = useQuery({
    queryKey: ["catalog", "categories"],
    queryFn: () => unwrap(api.GET("/api/v1/catalog/categories")),
    staleTime: 10 * 60_000,
  });
  const amount = parseDollarsToCents(amountText);
  const category = (categoryOverride !== "" ? categoryOverride : target?.category) ?? null;
  const ready = target !== null && amount !== null && amount > 0;
  const query = {
    ...(target?.merchant ? { merchant: target.merchant } : {}),
    ...(category ? { category } : {}),
    amount_cents: amount ?? 10000,
    portal,
  };
  const lookup = useQuery({
    queryKey: [...LOOKUP_KEY, query],
    queryFn: () => unwrap(api.GET("/api/v1/rewards/best-card", { params: { query } })),
    enabled: ready,
    placeholderData: keepPreviousData,
  });

  const choose = (next: Target) => {
    setTarget(next);
    setMerchantText(next.merchantName);
    setCategoryOverride("");
  };
  const data = lookup.data;
  const [first, ...rest] = data?.rankings ?? [];
  const winner = first && first.value_cents > 0 ? first : null;
  const others = winner ? rest : (data?.rankings ?? []);

  return (
    <div className="flex flex-col gap-5">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
        }}
      >
        <MerchantInput
          value={merchantText}
          onChange={(text) => {
            setMerchantText(text);
            if (target?.merchant) setTarget(null);
          }}
          onPick={(m: MerchantInfo) => {
            choose({ merchant: m.slug, merchantName: m.name, category: null });
          }}
        />
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Quick picks">
          <span className="mr-1 text-sm text-muted-foreground">Or try</span>
          {QUICK.map((q) => {
            const on =
              target !== null &&
              target.merchant === q.target.merchant &&
              target.category === q.target.category;
            return (
              <Button
                key={q.label}
                type="button"
                size="sm"
                variant={on ? "default" : "outline"}
                aria-pressed={on}
                className="rounded-full pointer-coarse:h-11 pointer-coarse:px-4"
                onClick={() => {
                  choose(q.target);
                }}
              >
                {q.label}
              </Button>
            );
          })}
        </div>
        <div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="-ml-2 text-muted-foreground pointer-coarse:h-11"
            aria-expanded={more}
            aria-controls={moreId}
            onClick={() => {
              setMore(!more);
            }}
          >
            More options
            <ChevronDown
              aria-hidden="true"
              className={cn("transition-transform", more && "rotate-180")}
            />
          </Button>
          <div
            id={moreId}
            hidden={!more}
            className="mt-2 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="lookup-category">Category</Label>
              <select
                id="lookup-category"
                className={cn(SELECT_CLASS, "w-full")}
                value={category ?? ""}
                onChange={(e) => {
                  const slug = e.target.value;
                  if (target?.merchant) {
                    setCategoryOverride(slug);
                  } else {
                    choose({ merchant: null, merchantName: "", category: slug || null });
                    setMerchantText("");
                  }
                }}
              >
                <option value="">
                  {target?.merchant ? "The merchant's usual category" : "Pick a category"}
                </option>
                {(categories.data ?? []).map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="lookup-amount">Amount ($)</Label>
              <Input
                id="lookup-amount"
                inputMode="decimal"
                className="pointer-coarse:h-11"
                value={amountText}
                aria-invalid={amount === null || amount <= 0}
                onChange={(e) => {
                  setAmountText(e.target.value);
                }}
              />
            </div>
            <label className="flex min-h-11 items-center gap-2 self-end text-sm">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={portal}
                onChange={(e) => {
                  setPortal(e.target.checked);
                }}
              />
              Booking through the card&apos;s travel portal
            </label>
          </div>
        </div>
      </form>

      <div aria-live="polite" className="flex flex-col gap-3">
        {!ready ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Store aria-hidden="true" className="size-4" />
            Search a store or pick a category to see which of your cards earns the most.
          </p>
        ) : lookup.isError ? (
          <ErrorBlock onRetry={() => void lookup.refetch()} retrying={lookup.isFetching}>
            {errorMessage(lookup.error)}
          </ErrorBlock>
        ) : !data ? (
          <LoadingBlock rows={2} label="Ranking your cards" />
        ) : (
          <>
            <p className="text-sm font-medium">
              {data.merchant ? `${data.merchant.name} · ` : ""}
              {data.category.name}, on {formatUsd(data.amount_cents)}
            </p>
            {data.notes.map((n) => (
              <InlineNotice
                key={n}
                action={
                  n.startsWith("Add the cards") ? (
                    <Button asChild size="sm" variant="outline">
                      <Link href="/wallet">Add cards</Link>
                    </Button>
                  ) : undefined
                }
              >
                {n}
              </InlineNotice>
            ))}
            {winner ? <Winner r={winner} cards={byId} /> : null}
            {others.length > 0 ? (
              <ol
                aria-label={winner ? "Your other cards" : "Your cards"}
                className="divide-y rounded-xl bg-card px-4 shadow-xs ring-1 ring-foreground/8"
              >
                {others.map((r) => (
                  <OtherRow key={r.card.id} r={r} cards={byId} />
                ))}
              </ol>
            ) : null}
            <p className="text-xs text-muted-foreground">
              As of {formatDate(data.on)}, counting caps you&apos;ve already used, your activations
              and picks, and your point values. Card terms change. Verify with the issuer. Not
              financial advice.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
