"use client";

import { unwrap, type CatalogCard } from "@rp/api-client";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useId, useState } from "react";

import { CardSwatch } from "@/components/card-swatch";
import { GenericCard } from "@/components/generic-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { feeText } from "@rp/shared/card-format";
import { searchCards, suggestForCategory } from "@rp/shared/next-card";

/** Every verified catalog card by name (shared cache with the other pickers). */
export function useCatalogCards() {
  return useQuery({
    queryKey: ["catalog", "cards", { sort: "name" }],
    queryFn: () =>
      unwrap(api.GET("/api/v1/catalog/cards", { params: { query: { sort: "name" } } })),
    staleTime: 10 * 60_000,
  });
}

export function useCategories() {
  return useQuery({
    queryKey: ["catalog", "categories"],
    queryFn: () => unwrap(api.GET("/api/v1/catalog/categories")),
    staleTime: 10 * 60_000,
  });
}

function ResultButton({ card, onPick }: { card: CatalogCard; onPick: (slug: string) => void }) {
  return (
    <li>
      <button
        type="button"
        className="flex min-h-11 w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        onClick={() => {
          onPick(card.slug);
        }}
      >
        <CardSwatch
          issuer={card.issuer}
          color={card.color}
          name={card.name}
          annualFeeCents={card.annual_fee_cents}
        />
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{card.name}</span>
          <span className="block text-xs text-muted-foreground">
            {card.issuer} · {feeText(card.annual_fee_cents)}
          </span>
        </span>
      </button>
    </li>
  );
}

/**
 * Pick a catalog card: type part of its name or issuer, or (with a category hint, e.g.
 * from a coverage gap) choose one of the cards that earn the most there.
 */
export function CardPicker({
  onPick,
  category = "",
  exclude = [],
}: {
  onPick: (slug: string) => void;
  /** A category slug: suggest the cards that earn the most in it. */
  category?: string;
  /** Catalog slugs to leave out of suggestions (cards you already hold). */
  exclude?: readonly string[];
}) {
  const id = useId();
  const [text, setText] = useState("");
  const catalog = useCatalogCards();
  const categories = useCategories();
  const cards = catalog.data?.cards ?? [];
  const matches = searchCards(cards, text);
  const categoryName = categories.data?.find((c) => c.slug === category)?.name;
  const suggestions =
    category && categories.data
      ? suggestForCategory(cards, category, categories.data, { exclude })
      : [];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={id}>Find a card</Label>
        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            id={id}
            type="search"
            autoComplete="off"
            placeholder="Card or issuer, e.g. Sapphire or Citi"
            className="pl-9 pointer-coarse:h-11"
            value={text}
            aria-describedby={`${id}-count`}
            onChange={(e) => {
              setText(e.target.value);
            }}
          />
        </div>
        <p id={`${id}-count`} className="sr-only" aria-live="polite">
          {text.trim() ? `${matches.length} matching cards` : ""}
        </p>
      </div>
      {text.trim() ? (
        matches.length === 0 ? (
          <p className="text-sm text-muted-foreground">No card matches &ldquo;{text}&rdquo;.</p>
        ) : (
          <ul aria-label="Matching cards" className="-mx-2 flex flex-col">
            {matches.map((c) => (
              <ResultButton key={c.slug} card={c} onPick={onPick} />
            ))}
          </ul>
        )
      ) : suggestions.length > 0 ? (
        <div className="flex flex-col gap-3">
          <h3 className="text-sm font-medium">
            Cards that earn the most on {categoryName ?? "this category"}
          </h3>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {suggestions.map((s) => (
              <li key={s.card.slug}>
                <button
                  type="button"
                  className="flex h-full w-full flex-col gap-2 rounded-xl p-2 text-left text-sm ring-1 ring-foreground/8 transition hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                  onClick={() => {
                    onPick(s.card.slug);
                  }}
                >
                  <span aria-hidden="true" className="block">
                    <GenericCard
                      name={s.card.name}
                      issuer={s.card.issuer}
                      network={s.card.network}
                      color={s.card.color}
                      annualFeeCents={s.card.annual_fee_cents}
                      size="sm"
                      tilt={false}
                      className="max-w-none"
                    />
                  </span>
                  <span className="font-medium">{s.card.name}</span>
                  <span className="text-xs text-muted-foreground">
                    Up to {s.centsPerDollar}¢ per $1 · {feeText(s.card.annual_fee_cents)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">
            At each program&apos;s default point value, before caps. Compare one to see what it adds
            on your own spending.
          </p>
        </div>
      ) : null}
    </div>
  );
}
