"use client";

import { unwrap, type CatalogCard } from "@rp/api-client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { SearchX } from "lucide-react";
import Link from "next/link";
import { useDeferredValue, useMemo, useState } from "react";

import { GenericCard } from "@/components/generic-card";
import { LastVerifiedBadge } from "@/components/last-verified-badge";
import { SELECT_CLASS } from "@/components/spending-controls";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ErrorBlock, LoadingBlock } from "@/components/ui/status-blocks";
import { api } from "@/lib/api";
import { bonusText, earnLines, feeText, rate } from "@/lib/card-format";
import { compareHref } from "@/lib/next-card";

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

/**
 * The card's best earn lines for a tile: the highest rates first (portal-only rates after
 * the rest, since they need booking through the issuer), then the everywhere rate.
 */
function topEarn(card: CatalogCard, most = 2) {
  const lines = earnLines(card.earn);
  const portal = (l: (typeof lines)[number]) => (l.earn.match_type === "portal" ? 1 : 0);
  const bonus = lines
    .filter((l) => l.earn.match_type !== "base")
    .sort((a, b) => portal(a) - portal(b) || Number(b.earn.multiplier) - Number(a.earn.multiplier));
  const base = lines.find((l) => l.earn.match_type === "base");
  return [...bonus.slice(0, most), ...(base ? [base] : [])];
}

function CatalogCardItem({ card }: { card: CatalogCard }) {
  const kind = card.program.kind;
  return (
    <li className="group relative flex flex-col gap-4 rounded-xl bg-card p-4 shadow-xs ring-1 ring-foreground/8 transition hover:shadow-md">
      <div aria-hidden="true">
        <GenericCard
          name={card.name}
          issuer={card.issuer}
          network={card.network}
          color={card.color}
          annualFeeCents={card.annual_fee_cents}
          className="max-w-none"
        />
      </div>
      <div className="flex flex-col gap-1">
        <h3 className="font-semibold">
          {/* The whole tile opens the card (stretched link). */}
          <Link
            href={`/cards/${card.slug}`}
            className="after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:ring-3 focus-visible:after:ring-ring/50"
          >
            {card.name}
          </Link>
        </h3>
        <p className="text-sm text-muted-foreground">
          {card.issuer} · {feeText(card.annual_fee_cents)}
        </p>
      </div>
      <ul className="flex flex-col gap-1 text-sm">
        {topEarn(card).map(({ key, earn: e, label }) => (
          <li key={key} className="flex gap-2">
            <span className="w-10 shrink-0 font-semibold tabular-nums">
              {rate(e.multiplier, kind)}
            </span>
            <span className="min-w-0 truncate text-muted-foreground">{label}</span>
          </li>
        ))}
      </ul>
      {card.signup_bonus ? (
        <p className="text-sm">
          <span className="font-medium">Welcome offer:</span>{" "}
          <span className="text-muted-foreground">{bonusText(card.signup_bonus)}</span>
        </p>
      ) : null}
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
        <LastVerifiedBadge date={card.last_verified_on} />
        <Link
          href={compareHref(card.slug)}
          className="relative z-10 inline-flex min-h-9 items-center text-sm font-medium text-primary underline-offset-4 hover:underline pointer-coarse:min-h-11"
        >
          Compare<span className="sr-only"> {card.name} with my cards</span>
        </Link>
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

  if (query.isPending) return <LoadingBlock variant="tiles" rows={6} label="Loading cards" />;
  if (query.isError) {
    return (
      <ErrorBlock onRetry={() => void query.refetch()} retrying={query.isFetching}>
        Couldn&apos;t load cards.
      </ErrorBlock>
    );
  }

  const { cards, disclaimer } = query.data;
  return (
    <div className="flex flex-col gap-5">
      <form
        role="search"
        className="grid grid-cols-2 items-end gap-3 rounded-xl bg-card p-4 shadow-xs ring-1 ring-foreground/8 md:grid-cols-[minmax(0,1fr)_auto_auto_auto]"
        onSubmit={(e) => {
          e.preventDefault();
        }}
      >
        <div className="col-span-2 flex flex-col gap-1.5 md:col-span-1">
          <Label htmlFor="card-search">Search</Label>
          <Input
            id="card-search"
            type="search"
            placeholder="Card or issuer name"
            className="pointer-coarse:h-11"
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
            className={`${SELECT_CLASS} w-full`}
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
            className={`${SELECT_CLASS} w-full`}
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
            className={`${SELECT_CLASS} w-full`}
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
        {cards.length} {cards.length === 1 ? "card" : "cards"}. {disclaimer}
      </p>
      {cards.length === 0 ? (
        <EmptyState icon={SearchX} title="No cards match">
          {all.data?.cards.length === 0
            ? "No verified cards yet. Run `carddata seed` to load them."
            : "Try fewer words, another issuer, or any fee."}
        </EmptyState>
      ) : (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {cards.map((card) => (
            <CatalogCardItem key={card.slug} card={card} />
          ))}
        </ul>
      )}
    </div>
  );
}
