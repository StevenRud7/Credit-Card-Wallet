"use client";

import { unwrap, type CatalogCard } from "@rp/api-client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useDeferredValue, useMemo, useState } from "react";

import { GenericCard } from "@/components/generic-card";
import { LastVerifiedBadge } from "@/components/last-verified-badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import {
  bonusText,
  capText,
  creditText,
  earnLines,
  feeText,
  rate,
  rotatingText,
} from "@/lib/card-format";

// Re-exported for existing imports/tests.
export { earnLabel, earnLines, rate } from "@/lib/card-format";

const FEE_RANGES = {
  any: {},
  none: { max_fee_cents: 0 },
  under100: { max_fee_cents: 10_000 },
  "100to400": { min_fee_cents: 10_000, max_fee_cents: 40_000 },
  over400: { min_fee_cents: 40_001 },
} as const;
type FeeRange = keyof typeof FEE_RANGES;

const SORTS = {
  issuer: "Issuer",
  name: "Name",
  fee_asc: "Lowest fee",
  fee_desc: "Highest fee",
} as const;
type Sort = keyof typeof SORTS;

const SELECT_CLASS =
  "h-9 rounded-lg border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30";

function CatalogCardItem({ card }: { card: CatalogCard }) {
  const kind = card.program.kind;
  return (
    <li className="flex flex-col gap-3 rounded-xl border p-4">
      <Link href={`/cards/${card.slug}`} className="rounded-xl focus-visible:ring-3">
        <GenericCard
          name={card.name}
          issuer={card.issuer}
          network={card.network}
          color={card.color}
          annualFeeCents={card.annual_fee_cents}
        />
      </Link>
      <div className="flex flex-wrap items-center gap-2">
        <LastVerifiedBadge date={card.last_verified_on} />
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Annual fee</dt>
        <dd>{feeText(card.annual_fee_cents)}</dd>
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
            <span className="font-medium">This quarter:</span> {rotatingText(card.rotating)}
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
      {card.signup_bonus ? (
        <p className="text-sm">
          <span className="font-medium">Welcome offer:</span> {bonusText(card.signup_bonus)}
        </p>
      ) : null}
      <div className="mt-auto flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <Link href={`/cards/${card.slug}`} className="underline">
          Full details
        </Link>
        <Link href={`/fit?card=${card.slug}`} className="underline">
          How would it fit me?
        </Link>
        {card.public_url ? (
          <a href={card.public_url} rel="noopener noreferrer" className="underline">
            Issuer&apos;s card page
          </a>
        ) : null}
      </div>
    </li>
  );
}

export function CatalogCardsList() {
  const [search, setSearch] = useState("");
  const [issuer, setIssuer] = useState("");
  const [fee, setFee] = useState<FeeRange>("any");
  const [sort, setSort] = useState<Sort>("issuer");
  // Typing updates the box at once; the (re)fetch follows the deferred value.
  const deferredSearch = useDeferredValue(search);

  // All verified cards, for the issuer menu (unfiltered).
  const all = useQuery({
    queryKey: ["catalog", "cards", {}],
    queryFn: () => unwrap(api.GET("/api/v1/catalog/cards")),
  });
  const filters = {
    ...(deferredSearch.trim() ? { q: deferredSearch.trim() } : {}),
    ...(issuer ? { issuer } : {}),
    ...FEE_RANGES[fee],
    ...(sort === "issuer" ? {} : { sort }),
  };
  const query = useQuery({
    queryKey: ["catalog", "cards", filters],
    queryFn: () => unwrap(api.GET("/api/v1/catalog/cards", { params: { query: filters } })),
    placeholderData: keepPreviousData,
  });
  const issuers = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of all.data?.cards ?? []) map.set(c.issuer_slug, c.issuer);
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [all.data]);

  if (query.isPending) return <Skeleton className="h-64 w-full" />;
  if (query.isError) {
    return <p className="text-sm text-destructive">Couldn&apos;t load cards. Try again later.</p>;
  }

  const { cards, disclaimer } = query.data;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{disclaimer}</p>
      <form
        role="search"
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
        }}
      >
        <div className="flex min-w-48 flex-1 flex-col gap-1.5">
          <Label htmlFor="card-search">Search</Label>
          <Input
            id="card-search"
            type="search"
            placeholder="Card or issuer name"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
            }}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="card-issuer">Issuer</Label>
          <select
            id="card-issuer"
            className={SELECT_CLASS}
            value={issuer}
            onChange={(e) => {
              setIssuer(e.target.value);
            }}
          >
            <option value="">All issuers</option>
            {issuers.map(([slug, name]) => (
              <option key={slug} value={slug}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="card-fee">Annual fee</Label>
          <select
            id="card-fee"
            className={SELECT_CLASS}
            value={fee}
            onChange={(e) => {
              setFee(e.target.value as FeeRange);
            }}
          >
            <option value="any">Any fee</option>
            <option value="none">No annual fee</option>
            <option value="under100">Up to $100</option>
            <option value="100to400">$100 to $400</option>
            <option value="over400">Over $400</option>
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="card-sort">Sort by</Label>
          <select
            id="card-sort"
            className={SELECT_CLASS}
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as Sort);
            }}
          >
            {Object.entries(SORTS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </form>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {cards.length} {cards.length === 1 ? "card" : "cards"}
      </p>
      {cards.length === 0 ? (
        <p className="text-sm">
          {all.data?.cards.length === 0
            ? "No verified cards yet. Run `carddata seed` to load them."
            : "No cards match these filters."}
        </p>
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
