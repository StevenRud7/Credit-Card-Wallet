"use client";

import { unwrap, type components } from "@rp/api-client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { MerchantInput, type MerchantInfo } from "@/components/merchant-input";
import { SELECT_CLASS } from "@/components/spending-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/auth";
import { formatDate, formatUsd, parseDollarsToCents } from "@/lib/format";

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

function RankingRow({ r, best }: { r: Ranking; best: boolean }) {
  return (
    <li
      className={`flex flex-col gap-1.5 rounded-lg border p-3 text-sm ${best ? "border-primary" : ""}`}
    >
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2">
          <span
            aria-hidden
            className="inline-block h-5 w-8 rounded"
            style={{ background: r.card.color }}
          />
          <span className="font-medium">{r.card.nickname ?? r.card.name}</span>
          {best ? <Badge>Use this</Badge> : null}
        </span>
        <span className="tabular-nums">
          <span className="font-semibold">{formatUsd(r.value_cents)}</span>{" "}
          <span className="text-muted-foreground">({r.cents_per_dollar}¢ per $1)</span>
        </span>
      </span>
      <span className="text-muted-foreground">
        {r.reasons.join(" · ")}
        {r.reasons.length > 0 ? " · " : ""}
        {r.program}
      </span>
    </li>
  );
}

export function BestCardLookup() {
  const [merchantText, setMerchantText] = useState("");
  const [target, setTarget] = useState<Target | null>(null);
  const [categoryOverride, setCategoryOverride] = useState("");
  const [amountText, setAmountText] = useState("100.00");
  const [portal, setPortal] = useState(false);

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

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Quick picks">
        {QUICK.map((q) => (
          <Button
            key={q.label}
            size="sm"
            variant={
              target !== null &&
              target.merchant === q.target.merchant &&
              target.category === q.target.category
                ? "default"
                : "outline"
            }
            onClick={() => {
              choose(q.target);
            }}
          >
            {q.label}
          </Button>
        ))}
      </div>

      <form
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
        onSubmit={(e) => {
          e.preventDefault();
        }}
      >
        <div className="sm:col-span-2">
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
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="lookup-category">Category</Label>
          <select
            id="lookup-category"
            className={SELECT_CLASS}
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
            value={amountText}
            aria-invalid={amount === null || amount <= 0}
            onChange={(e) => {
              setAmountText(e.target.value);
            }}
          />
        </div>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input
            type="checkbox"
            checked={portal}
            onChange={(e) => {
              setPortal(e.target.checked);
            }}
          />
          Booking through the card&apos;s travel portal
        </label>
      </form>

      {!ready ? (
        <p className="text-sm text-muted-foreground">
          Pick a quick option, search for a merchant, or choose a category.
        </p>
      ) : lookup.isError ? (
        <p role="alert" className="text-destructive">
          {errorMessage(lookup.error)}
        </p>
      ) : !lookup.data ? (
        <Skeleton className="h-32 w-full" />
      ) : (
        <section className="flex flex-col gap-3" aria-live="polite">
          <h2 className="text-lg font-semibold">
            {lookup.data.merchant ? `${lookup.data.merchant.name} · ` : ""}
            {lookup.data.category.name}: {formatUsd(lookup.data.amount_cents)}
          </h2>
          {lookup.data.notes.map((n) => (
            <p key={n} className="rounded-lg bg-muted/50 p-3 text-sm">
              {n}{" "}
              {n.startsWith("Add the cards") ? (
                <Link href="/wallet" className="underline">
                  Go to Wallet
                </Link>
              ) : null}
            </p>
          ))}
          <ol className="flex flex-col gap-2">
            {lookup.data.rankings.map((r, i) => (
              <RankingRow key={r.card.id} r={r} best={i === 0 && r.value_cents > 0} />
            ))}
          </ol>
          <p className="text-xs text-muted-foreground">
            As of {formatDate(lookup.data.on)}, counting caps you&apos;ve already used, your
            activations and picks, and your point values. Card terms change. Verify with the issuer.
            Not financial advice.
          </p>
        </section>
      )}
    </div>
  );
}
