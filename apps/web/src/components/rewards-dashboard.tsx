"use client";

import { unwrap, type components, type paths } from "@rp/api-client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { RewardsChart } from "@/components/rewards-chart";
import { SELECT_CLASS } from "@/components/spending-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/auth";
import { formatDate, formatUsd, todayIso } from "@/lib/format";
import { capturePercent, rangeFor, type RangePreset } from "@/lib/rewards";

type Summary = components["schemas"]["RewardsSummaryResponse"];
type Group = components["schemas"]["RewardGroup"];
type MissedItem = components["schemas"]["MissedItem"];
type SummaryQuery = NonNullable<paths["/api/v1/rewards/summary"]["get"]["parameters"]["query"]>;

// Under ["transactions"], so logging or editing spending refreshes the dashboard too.
const REWARDS_KEY = ["transactions", "rewards"] as const;

const RANGES: { value: RangePreset; label: string }[] = [
  { value: "6m", label: "Last 6 months" },
  { value: "12m", label: "Last 12 months" },
  { value: "ytd", label: "This year" },
  { value: "month", label: "This month" },
];

function Figure({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-lg border p-3">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-xl font-semibold tabular-nums">{value}</span>
      {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
    </div>
  );
}

function Totals({ summary }: { summary: Summary }) {
  const t = summary.totals;
  const captured = capturePercent(t.earned_cents, t.optimal_cents);
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
      <Figure label="Earned" value={formatUsd(t.earned_cents)} />
      <Figure label="Missed" value={formatUsd(t.missed_cents)} hint="vs. your best card" />
      <Figure
        label="Captured"
        value={captured == null ? "—" : `${captured}%`}
        hint="of what your wallet could earn"
      />
      <Figure
        label="Spending"
        value={formatUsd(t.spend_cents)}
        hint={`${t.transaction_count} transaction${t.transaction_count === 1 ? "" : "s"}`}
      />
      <Link
        href="/wallet/credits"
        className="rounded-lg focus-visible:outline-2 focus-visible:outline-ring"
      >
        <Figure
          label="Unused credits"
          value={formatUsd(summary.unused_credits_cents)}
          hint="statement credits that reset unused"
        />
      </Link>
    </div>
  );
}

function Breakdown({ groups }: { groups: Group[] }) {
  const max = Math.max(1, ...groups.map((g) => g.optimal_cents));
  return (
    <ul className="flex flex-col gap-3">
      {groups.map((g) => (
        <li key={g.key} className="flex flex-col gap-1 text-sm">
          <span className="flex justify-between gap-2">
            <span className="flex items-center gap-2 font-medium">
              {g.color ? (
                <span
                  aria-hidden
                  className="inline-block size-3 rounded-sm"
                  style={{ background: g.color }}
                />
              ) : null}
              {g.label}
            </span>
            <span className="tabular-nums">
              {formatUsd(g.earned_cents)}
              {g.missed_cents > 0 ? (
                <span className="text-muted-foreground"> + {formatUsd(g.missed_cents)} missed</span>
              ) : null}
            </span>
          </span>
          <span
            className="flex h-2 overflow-hidden rounded-full bg-muted"
            role="img"
            aria-label={`${g.label}: ${formatUsd(g.earned_cents)} earned, ${formatUsd(g.missed_cents)} missed`}
          >
            <span
              className="bg-chart-earned"
              style={{ width: `${(Math.max(0, g.earned_cents) / max) * 100}%` }}
            />
            <span
              className="bg-chart-missed"
              style={{ width: `${(g.missed_cents / max) * 100}%` }}
            />
          </span>
        </li>
      ))}
    </ul>
  );
}

function MissedRow({ item }: { item: MissedItem }) {
  const used = item.card ? (item.card.nickname ?? item.card.name) : "no card recorded";
  const best = item.best_card ? (item.best_card.nickname ?? item.best_card.name) : "another card";
  return (
    <li className="flex flex-col gap-1 rounded-lg border px-3 py-2 text-sm">
      <span className="flex flex-wrap justify-between gap-2">
        <span>
          <span className="font-medium">{item.merchant}</span>{" "}
          <span className="text-muted-foreground">
            {formatDate(item.occurred_on)} · {formatUsd(item.amount_cents)} · {item.category.name}
          </span>
        </span>
        <span className="font-medium tabular-nums text-destructive">
          {formatUsd(item.missed_cents)} missed
        </span>
      </span>
      <span className="text-muted-foreground">
        Used {used} ({formatUsd(item.earned_cents)}). {best} would have earned{" "}
        {formatUsd(item.optimal_cents)}
        {item.reasons.length > 0 ? `: ${item.reasons.join(", ")}` : ""}.
      </span>
      {item.used_card_notes.length > 0 ? (
        <span className="text-xs text-muted-foreground">{item.used_card_notes.join(" · ")}</span>
      ) : null}
    </li>
  );
}

export function RewardsDashboard() {
  const [preset, setPreset] = useState<RangePreset>("6m");
  const [groupBy, setGroupBy] = useState<"category" | "card">("card");
  const range = rangeFor(preset, todayIso());

  const monthly = useQuery({
    queryKey: [...REWARDS_KEY, "summary", "month", range],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/rewards/summary", {
          params: { query: { ...range, group_by: "month" } satisfies SummaryQuery },
        }),
      ),
    placeholderData: keepPreviousData,
  });
  const grouped = useQuery({
    queryKey: [...REWARDS_KEY, "summary", groupBy, range],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/rewards/summary", {
          params: { query: { ...range, group_by: groupBy } satisfies SummaryQuery },
        }),
      ),
    placeholderData: keepPreviousData,
  });
  const missed = useQuery({
    queryKey: [...REWARDS_KEY, "missed", range],
    queryFn: () =>
      unwrap(api.GET("/api/v1/rewards/missed", { params: { query: { ...range, limit: 10 } } })),
    placeholderData: keepPreviousData,
  });

  if (monthly.isError) {
    return (
      <p role="alert" className="text-destructive">
        {errorMessage(monthly.error)}
      </p>
    );
  }
  const summary = monthly.data;
  const empty = summary?.totals.transaction_count === 0;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="rewards-range">Period</Label>
          <select
            id="rewards-range"
            className={SELECT_CLASS}
            value={preset}
            onChange={(e) => {
              setPreset(e.target.value as RangePreset);
            }}
          >
            {RANGES.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </div>
        {summary ? (
          <p className="text-sm text-muted-foreground">
            {formatDate(summary.date_from)} to {formatDate(summary.date_to)}. Values at your point
            values.
          </p>
        ) : null}
      </div>

      {summary ? <Totals summary={summary} /> : <Skeleton className="h-20 w-full" />}

      {summary && summary.unknown_card_count > 0 ? (
        <p className="rounded-lg bg-muted/50 p-3 text-sm">
          {summary.unknown_card_count} purchase
          {summary.unknown_card_count === 1 ? " has" : "s have"} no card recorded, so they count as
          earning nothing.{" "}
          <Link href="/transactions" className="underline">
            Add the card on Transactions
          </Link>
          .
        </p>
      ) : null}

      {empty ? (
        <Card>
          <CardContent className="flex flex-col gap-2 py-6 text-sm">
            <p>No spending in this period yet.</p>
            <p className="text-muted-foreground">
              <Link href="/wallet" className="underline">
                Add your cards
              </Link>
              , then{" "}
              <Link href="/spending" className="underline">
                log some spending
              </Link>{" "}
              to see what you earned and what you missed.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
          <Card>
            <CardHeader>
              <CardTitle>Earned vs. missed</CardTitle>
              <CardDescription>By month</CardDescription>
            </CardHeader>
            <CardContent>
              {summary ? (
                <RewardsChart groups={summary.groups} />
              ) : (
                <Skeleton className="h-56 w-full" />
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-2">
              <div className="flex flex-col gap-1.5">
                <CardTitle>Breakdown</CardTitle>
                <CardDescription>Earned, plus what was missed</CardDescription>
              </div>
              <select
                aria-label="Group by"
                className={SELECT_CLASS}
                value={groupBy}
                onChange={(e) => {
                  setGroupBy(e.target.value as "category" | "card");
                }}
              >
                <option value="card">By card</option>
                <option value="category">By category</option>
              </select>
            </CardHeader>
            <CardContent>
              {grouped.data ? (
                <Breakdown groups={grouped.data.groups} />
              ) : grouped.isError ? (
                <p role="alert" className="text-destructive">
                  {errorMessage(grouped.error)}
                </p>
              ) : (
                <Skeleton className="h-40 w-full" />
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {!empty ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">Biggest misses</h2>
          {missed.isError ? (
            <p role="alert" className="text-destructive">
              {errorMessage(missed.error)}
            </p>
          ) : !missed.data ? (
            <Skeleton className="h-24 w-full" />
          ) : missed.data.items.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nothing missed: every purchase was on the best card in your wallet.
            </p>
          ) : (
            <>
              <ul className="flex flex-col gap-2">
                {missed.data.items.map((item) => (
                  <MissedRow key={item.transaction_id} item={item} />
                ))}
              </ul>
              {missed.data.missed_count > missed.data.items.length ? (
                <p className="text-sm text-muted-foreground">
                  Showing the top {missed.data.items.length} of {missed.data.missed_count} purchases
                  that missed value ({formatUsd(missed.data.total_missed_cents)} in total).
                </p>
              ) : null}
            </>
          )}
          <p className="text-xs text-muted-foreground">
            &quot;Missed&quot; compares each purchase with the best card you held that day, given
            caps you had already used. Purchases from before we first verified a card use the terms
            we verified then. Not financial advice.
          </p>
        </section>
      ) : null}
    </div>
  );
}
