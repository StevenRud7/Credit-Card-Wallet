"use client";

import { unwrap, type components } from "@rp/api-client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";

import {
  DEFAULT_SPENDING,
  SELECT_CLASS,
  SpendingControls,
  spendingInput,
  useWalletCards,
  type SpendingState,
} from "@/components/spending-controls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/auth";
import { formatUsd } from "@/lib/format";
import { signedUsd, toggle, useDebouncedValue } from "@/lib/recommendations";

type Totals = components["schemas"]["WalletTotals"];

const ROWS: { key: keyof Totals; label: string }[] = [
  { key: "rewards_cents", label: "Yearly rewards" },
  { key: "fees_cents", label: "Annual fees" },
  { key: "net_cents", label: "Net (rewards minus fees)" },
  { key: "benefits_cents", label: "Credits and awards you'd use" },
  { key: "net_with_benefits_cents", label: "Net with credits" },
];

export function WhatIfView() {
  const params = useSearchParams();
  const [added, setAdded] = useState<string[]>(() =>
    (params.get("add") ?? "").split(",").filter(Boolean),
  );
  const [removed, setRemoved] = useState<string[]>([]);
  const [picker, setPicker] = useState("");
  const [spending, setSpending] = useState<SpendingState>(DEFAULT_SPENDING);
  const wallet = useWalletCards();

  const catalog = useQuery({
    queryKey: ["catalog", "cards", { sort: "name" }],
    queryFn: () =>
      unwrap(api.GET("/api/v1/catalog/cards", { params: { query: { sort: "name" } } })),
  });
  const catalogNames = useMemo(
    () => new Map((catalog.data?.cards ?? []).map((c) => [c.slug, c.name])),
    [catalog.data],
  );

  const request = useDebouncedValue({ added, removed, spending }, 300);
  const input = spendingInput(request.spending);
  const body =
    "error" in input
      ? null
      : { ...input, add_card_slugs: request.added, remove_user_card_ids: request.removed };
  const result = useQuery({
    queryKey: ["recommendations", "what-if", body],
    queryFn: () =>
      body
        ? unwrap(api.POST("/api/v1/recommendations/what-if", { body }))
        : Promise.reject(new Error("Nothing to analyze yet.")),
    enabled: body !== null,
    placeholderData: keepPreviousData,
  });

  const memberId = spending.memberId;
  const memberCards = (wallet.data?.cards ?? []).filter(
    (c) =>
      c.status === "open" &&
      (memberId ? c.member.id === memberId : c.member.id === result.data?.member.id),
  );
  const data = result.data;

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2 className="text-base font-semibold">Your cards</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            {memberCards.length === 0 ? (
              <p className="text-muted-foreground">
                No open cards for this member.{" "}
                <Link href="/wallet" className="underline">
                  Add cards to your wallet
                </Link>
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {memberCards.map((c) => {
                  const out = removed.includes(c.id);
                  return (
                    <li key={c.id}>
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={!out}
                          onChange={() => {
                            setRemoved((r) => toggle(r, c.id));
                          }}
                        />
                        <span className={out ? "text-muted-foreground line-through" : undefined}>
                          {c.nickname ?? c.card.name}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="text-xs text-muted-foreground">
              Untick a card to see your wallet without it.
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>
              <h2 className="text-base font-semibold">Cards to add</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (picker && !added.includes(picker)) setAdded([...added, picker]);
                setPicker("");
              }}
            >
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="add-card">Catalog card</Label>
                <select
                  id="add-card"
                  className={SELECT_CLASS}
                  value={picker}
                  onChange={(e) => {
                    setPicker(e.target.value);
                  }}
                >
                  <option value="">Choose a card</option>
                  {(catalog.data?.cards ?? []).map((c) => (
                    <option key={c.slug} value={c.slug} disabled={added.includes(c.slug)}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <Button type="submit" size="sm" disabled={!picker}>
                Add
              </Button>
            </form>
            {added.length > 0 ? (
              <ul className="flex flex-wrap gap-2">
                {added.map((slug) => (
                  <li key={slug}>
                    <Badge variant="secondary" className="gap-1">
                      {catalogNames.get(slug) ?? slug}
                      <button
                        type="button"
                        className="ml-1 rounded-sm px-1 hover:bg-muted"
                        aria-label={`Take ${catalogNames.get(slug) ?? slug} out`}
                        onClick={() => {
                          setAdded((a) => a.filter((s) => s !== slug));
                        }}
                      >
                        ×
                      </button>
                    </Badge>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">No cards added yet.</p>
            )}
          </CardContent>
        </Card>
      </div>

      <SpendingControls
        value={spending}
        onChange={(next) => {
          // Removed cards belong to one member's wallet.
          if (next.memberId !== spending.memberId) setRemoved([]);
          setSpending(next);
        }}
      />
      {"error" in input && spending.source === "profile" ? (
        <p className="text-sm text-muted-foreground">{input.error}</p>
      ) : null}

      {result.isPending && body !== null ? (
        <Skeleton className="h-64 w-full" />
      ) : result.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(result.error)}
        </p>
      ) : data ? (
        <div className="flex flex-col gap-6" aria-busy={result.isFetching} aria-live="polite">
          <Card>
            <CardHeader>
              <CardTitle>
                <h2 className="text-base font-semibold">Before and after, per year</h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-muted-foreground">
                  <tr>
                    <th scope="col" className="py-1 pr-3 font-medium">
                      <span className="sr-only">Measure</span>
                    </th>
                    <th scope="col" className="py-1 pr-3 text-right font-medium">
                      Now
                    </th>
                    <th scope="col" className="py-1 pr-3 text-right font-medium">
                      What-if
                    </th>
                    <th scope="col" className="py-1 text-right font-medium">
                      Change
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {ROWS.map((row) => (
                    <tr key={row.key} className="border-t">
                      <th scope="row" className="py-1.5 pr-3 text-left font-normal">
                        {row.label}
                      </th>
                      <td className="py-1.5 pr-3 text-right tabular-nums">
                        {formatUsd(data.before[row.key])}
                      </td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">
                        {formatUsd(data.after[row.key])}
                      </td>
                      <td className="py-1.5 text-right font-medium tabular-nums">
                        {signedUsd(data.delta[row.key])}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {added.length > 0 ? (
                <p className="mt-3 text-sm">
                  Overlap: <span className="font-medium">{data.overlap_pct}%</span> of your spending
                  isn&apos;t improved by the added cards.
                </p>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2 className="text-base font-semibold">Each card&apos;s share</h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-muted-foreground">
                  <tr>
                    <th scope="col" className="py-1 pr-3 font-medium">
                      Card
                    </th>
                    <th scope="col" className="py-1 pr-3 text-right font-medium">
                      Rewards now
                    </th>
                    <th scope="col" className="py-1 text-right font-medium">
                      What-if
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.cards.map((c) => (
                    <tr key={c.id} className="border-t">
                      <th scope="row" className="py-1.5 pr-3 text-left font-normal">
                        <span className="flex items-center gap-2">
                          <span
                            aria-hidden
                            className="size-3 rounded-sm"
                            style={{ background: c.color }}
                          />
                          {c.name}
                          {c.status !== "kept" ? (
                            <Badge variant="outline">
                              {c.status === "added" ? "Added" : "Removed"}
                            </Badge>
                          ) : null}
                        </span>
                      </th>
                      <td className="py-1.5 pr-3 text-right tabular-nums">
                        {formatUsd(c.before_cents)}
                      </td>
                      <td className="py-1.5 text-right tabular-nums">{formatUsd(c.after_cents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2 className="text-base font-semibold">Why</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
                {data.reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </CardContent>
          </Card>
          <ul className="text-xs text-muted-foreground">
            {data.disclaimers.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
