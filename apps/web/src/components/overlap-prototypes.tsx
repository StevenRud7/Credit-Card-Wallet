"use client";

import { unwrap } from "@rp/api-client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { OverlapMatrix, OverlapShareBar, OverlapVenn } from "@/components/overlap-visuals";
import { SELECT_CLASS } from "@/components/spending-controls";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/auth";

const PROTOTYPES = [
  {
    id: "A",
    title: "A. Stacked share bar",
    note: "All your spending in one bar; each category split into what the card wins and what overlaps.",
    View: OverlapShareBar,
  },
  {
    id: "B",
    title: "B. Two circles (Venn-style)",
    note: "The shared area grows with the overlap %. Category names sit under each region.",
    View: OverlapVenn,
  },
  {
    id: "C",
    title: "C. Category matrix",
    note: "Cents per dollar by category, now vs. with the card. Equal bars mean overlap.",
    View: OverlapMatrix,
  },
] as const;

export function OverlapPrototypes() {
  const [slug, setSlug] = useState("");
  const catalog = useQuery({
    queryKey: ["catalog", "cards", { sort: "name" }],
    queryFn: () =>
      unwrap(api.GET("/api/v1/catalog/cards", { params: { query: { sort: "name" } } })),
  });
  const candidate = slug === "" ? (catalog.data?.cards[0]?.slug ?? "") : slug;
  const fit = useQuery({
    queryKey: ["recommendations", "fit", { card_slugs: [candidate], usage_pct: 50 }],
    queryFn: () =>
      unwrap(
        api.POST("/api/v1/recommendations/fit", {
          body: { card_slugs: [candidate], usage_pct: 50 },
        }),
      ),
    enabled: candidate !== "",
    placeholderData: keepPreviousData,
  });
  const result = fit.data?.results[0];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="proto-card">Candidate card (uses your last 12 months of spending)</Label>
        <select
          id="proto-card"
          className={`${SELECT_CLASS} max-w-sm`}
          value={candidate}
          onChange={(e) => {
            setSlug(e.target.value);
          }}
        >
          {(catalog.data?.cards ?? []).map((c) => (
            <option key={c.slug} value={c.slug}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      {fit.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(fit.error)}
        </p>
      ) : !result ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <div className="grid gap-6 lg:grid-cols-3" aria-busy={fit.isFetching}>
          {PROTOTYPES.map(({ id, title, note, View }) => (
            <Card key={id}>
              <CardHeader>
                <CardTitle>
                  <h2 className="text-base font-semibold">{title}</h2>
                </CardTitle>
                <p className="text-sm text-muted-foreground">{note}</p>
              </CardHeader>
              <CardContent>
                <View result={result} />
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
