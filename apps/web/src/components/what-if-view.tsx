"use client";

import { unwrap, type components } from "@rp/api-client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";

import { useCatalogCards } from "@/components/card-picker";
import { CardSwatch } from "@/components/card-swatch";
import { BasisNote } from "@/components/compare-parts";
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
import { InlineNotice } from "@/components/ui/inline-notice";
import { Label } from "@/components/ui/label";
import { Section, SectionStack } from "@/components/ui/section";
import { StatGrid, StatTile } from "@/components/ui/stat-tile";
import { ErrorBlock, LoadingBlock } from "@/components/ui/status-blocks";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/auth";
import { formatUsd } from "@rp/shared/format";
import { signedUsd, toggle } from "@rp/shared/recommendations";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { cn } from "@/lib/utils";

type Totals = components["schemas"]["WalletTotals"];

const ROWS: { key: keyof Totals; label: string }[] = [
  { key: "rewards_cents", label: "Yearly rewards" },
  { key: "fees_cents", label: "Annual fees" },
  { key: "net_cents", label: "Net (rewards minus fees)" },
  { key: "benefits_cents", label: "Credits and awards you'd use" },
  { key: "net_with_benefits_cents", label: "Net with credits" },
];

const PANEL = "rounded-xl bg-card p-5 text-card-foreground shadow-xs ring-1 ring-foreground/8";

/** What if: add catalog cards or take yours out; yearly totals update as you go. */
export function WhatIfView() {
  const params = useSearchParams();
  const [added, setAdded] = useState<string[]>(() =>
    (params.get("add") ?? "").split(",").filter(Boolean),
  );
  const [removed, setRemoved] = useState<string[]>([]);
  const [picker, setPicker] = useState("");
  const [spending, setSpending] = useState<SpendingState>(DEFAULT_SPENDING);
  const wallet = useWalletCards();

  const catalog = useCatalogCards();
  const catalogBySlug = useMemo(
    () => new Map((catalog.data?.cards ?? []).map((c) => [c.slug, c])),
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
    <SectionStack>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className={PANEL}>
          <h2 className="text-lg font-semibold">Your cards</h2>
          <p className="text-sm text-muted-foreground">
            Untick a card to see your wallet without it.
          </p>
          {memberCards.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">
              No open cards here yet.{" "}
              <Link
                href="/wallet?add=1"
                className="font-medium text-primary underline-offset-4 hover:underline"
              >
                Add a card
              </Link>
            </p>
          ) : (
            <ul className="mt-3 flex flex-col">
              {memberCards.map((c) => {
                const out = removed.includes(c.id);
                return (
                  <li key={c.id}>
                    <label className="flex min-h-11 items-center gap-3 rounded-lg text-sm">
                      <input
                        type="checkbox"
                        className="size-4 accent-primary"
                        checked={!out}
                        onChange={() => {
                          setRemoved((r) => toggle(r, c.id));
                        }}
                      />
                      <CardSwatch
                        issuer={c.card.issuer}
                        color={c.card.color}
                        name={c.card.name}
                        annualFeeCents={c.card.annual_fee_cents}
                        className={cn(out && "opacity-40")}
                      />
                      <span className={out ? "text-muted-foreground line-through" : "font-medium"}>
                        {c.nickname ?? c.card.name}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className={PANEL}>
          <h2 className="text-lg font-semibold">Cards to add</h2>
          <p className="text-sm text-muted-foreground">
            Try cards from the catalog alongside yours.
          </p>
          <form
            className="mt-3 flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (picker && !added.includes(picker)) setAdded([...added, picker]);
              setPicker("");
            }}
          >
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <Label htmlFor="add-card">Catalog card</Label>
              <select
                id="add-card"
                className={cn(SELECT_CLASS, "w-full")}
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
            <Button type="submit" disabled={!picker} className="pointer-coarse:h-11">
              Add
            </Button>
          </form>
          {added.length > 0 ? (
            <ul className="mt-3 flex flex-col">
              {added.map((slug) => {
                const card = catalogBySlug.get(slug);
                const name = card?.name ?? slug;
                return (
                  <li key={slug} className="flex min-h-11 items-center gap-3 text-sm">
                    {card ? (
                      <CardSwatch
                        issuer={card.issuer}
                        color={card.color}
                        name={card.name}
                        annualFeeCents={card.annual_fee_cents}
                      />
                    ) : null}
                    <span className="flex-1 font-medium">{name}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="pointer-coarse:size-11"
                      aria-label={`Take ${name} out`}
                      onClick={() => {
                        setAdded((a) => a.filter((s) => s !== slug));
                      }}
                    >
                      <X aria-hidden="true" />
                    </Button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">No cards added yet.</p>
          )}
        </div>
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
        <InlineNotice>{input.error}</InlineNotice>
      ) : null}

      {result.isPending && body !== null ? (
        <LoadingBlock variant="tiles" rows={3} label="Working it out" />
      ) : result.isError ? (
        <ErrorBlock onRetry={() => void result.refetch()} retrying={result.isFetching}>
          {errorMessage(result.error)}
        </ErrorBlock>
      ) : data ? (
        <div className="flex flex-col gap-10" aria-busy={result.isFetching} aria-live="polite">
          <BasisNote
            basis={data.spending_basis}
            chosen={spending.basis ?? "auto"}
            onChoose={(basis) => {
              setSpending({ ...spending, basis });
            }}
          />
          <StatGrid columns={3}>
            <StatTile
              label="Net with credits"
              value={signedUsd(data.delta.net_with_benefits_cents)}
              tone={
                data.delta.net_with_benefits_cents > 0
                  ? "success"
                  : data.delta.net_with_benefits_cents < 0
                    ? "warning"
                    : "default"
              }
              hint="change a year"
            />
            <StatTile
              label="Yearly rewards"
              value={formatUsd(data.after.rewards_cents)}
              hint={`now ${formatUsd(data.before.rewards_cents)}`}
            />
            <StatTile
              label="Overlap"
              value={added.length > 0 ? `${data.overlap_pct}%` : "–"}
              hint={
                added.length > 0
                  ? "of your spending the added cards don't improve"
                  : "add a card to see it"
              }
              className="col-span-2 sm:col-span-1"
            />
          </StatGrid>

          <Section title="Before and after, per year" card>
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground">
                <tr>
                  <th scope="col" className="py-2 pr-3 font-medium">
                    <span className="sr-only">Measure</span>
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">
                    Now
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">
                    What if
                  </th>
                  <th scope="col" className="py-2 text-right font-medium">
                    Change
                  </th>
                </tr>
              </thead>
              <tbody>
                {ROWS.map((row) => (
                  <tr key={row.key} className="border-t">
                    <th scope="row" className="py-2 pr-3 text-left font-normal">
                      {row.label}
                    </th>
                    <td className="py-2 pr-3 text-right tabular-nums">
                      {formatUsd(data.before[row.key])}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">
                      {formatUsd(data.after[row.key])}
                    </td>
                    <td className="py-2 text-right font-medium tabular-nums">
                      {signedUsd(data.delta[row.key])}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>

          <Section title="Each card's share" card>
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground">
                <tr>
                  <th scope="col" className="py-2 pr-3 font-medium">
                    Card
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">
                    Rewards now
                  </th>
                  <th scope="col" className="py-2 text-right font-medium">
                    What if
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.cards.map((c) => (
                  <tr key={c.id} className="border-t">
                    <th scope="row" className="py-2 pr-3 text-left font-normal">
                      <span className="flex flex-wrap items-center gap-2">
                        {c.name}
                        {c.status !== "kept" ? (
                          <Badge variant="outline">
                            {c.status === "added" ? "Added" : "Removed"}
                          </Badge>
                        ) : null}
                      </span>
                    </th>
                    <td className="py-2 pr-3 text-right tabular-nums">
                      {formatUsd(c.before_cents)}
                    </td>
                    <td className="py-2 text-right tabular-nums">{formatUsd(c.after_cents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>

          <Section title="Why" card>
            <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm">
              {data.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </Section>
          <p className="text-xs text-muted-foreground">{data.disclaimers.join(" ")}</p>
        </div>
      ) : null}
    </SectionStack>
  );
}
