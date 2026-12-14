"use client";

import { unwrap } from "@rp/api-client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

import { OverlapShareBar } from "@/components/overlap-visuals";
import {
  DEFAULT_SPENDING,
  SELECT_CLASS,
  SpendingControls,
  spendingInput,
  type SpendingState,
} from "@/components/spending-controls";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/auth";
import { formatDate, formatUsd } from "@/lib/format";
import {
  centsPerDollar,
  signedUsd,
  useDebouncedValue,
  type FitResult,
} from "@/lib/recommendations";

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-lg border p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-lg font-semibold tabular-nums">{value}</dd>
      {hint ? <dd className="text-xs text-muted-foreground">{hint}</dd> : null}
    </div>
  );
}

export function FitResultView({ result }: { result: FitResult }) {
  const gains = result.categories.filter((c) => c.gain_cents !== 0);
  return (
    <div className="flex flex-col gap-6">
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat
          label="Overlap"
          value={`${result.overlap_pct}%`}
          hint="of your spending it doesn't improve"
        />
        <Stat
          label="Rewards it adds"
          value={signedUsd(result.marginal_rewards_cents)}
          hint="a year"
        />
        <Stat
          label="After the annual fee"
          value={signedUsd(result.steady_state_net_cents)}
          hint={`fee ${formatUsd(result.annual_fee_cents)}`}
        />
        <Stat
          label="First year"
          value={signedUsd(result.first_year_net_cents)}
          hint={`with ${formatUsd(result.first_year_extras_cents)} in extras`}
        />
      </dl>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2 className="text-base font-semibold">Overlap with your cards</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <OverlapShareBar result={result} />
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
            {result.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2 className="text-base font-semibold">Gains by category</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {gains.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              It doesn&apos;t earn more than your current cards in any category.
            </p>
          ) : (
            <table className="w-full text-sm">
              <caption className="sr-only">
                Yearly value by category, now and with this card
              </caption>
              <thead className="text-left text-muted-foreground">
                <tr>
                  <th scope="col" className="py-1 pr-3 font-medium">
                    Category
                  </th>
                  <th scope="col" className="py-1 pr-3 text-right font-medium">
                    Spend
                  </th>
                  <th scope="col" className="py-1 pr-3 text-right font-medium">
                    Now
                  </th>
                  <th scope="col" className="py-1 pr-3 text-right font-medium">
                    With it
                  </th>
                  <th scope="col" className="py-1 text-right font-medium">
                    Change
                  </th>
                </tr>
              </thead>
              <tbody>
                {gains.map((c) => (
                  <tr key={c.category.slug} className="border-t">
                    <th scope="row" className="py-1.5 pr-3 text-left font-normal">
                      {c.category.name}
                      {c.best_before ? (
                        <span className="block text-xs text-muted-foreground">
                          now on {c.best_before}
                        </span>
                      ) : null}
                    </th>
                    <td className="py-1.5 pr-3 text-right tabular-nums">
                      {formatUsd(c.spend_cents)}
                    </td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">
                      {formatUsd(c.before_cents)}{" "}
                      <span className="text-xs text-muted-foreground">
                        {centsPerDollar(c.before_cents, c.spend_cents)}
                      </span>
                    </td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">
                      {formatUsd(c.after_cents)}{" "}
                      <span className="text-xs text-muted-foreground">
                        {centsPerDollar(c.after_cents, c.spend_cents)}
                      </span>
                    </td>
                    <td className="py-1.5 text-right font-medium tabular-nums">
                      {signedUsd(c.gain_cents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2 className="text-base font-semibold">First-year extras</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Sign-up bonus</dt>
            <dd>
              {result.signup_bonus_reachable === null
                ? "None listed"
                : `${formatUsd(result.signup_bonus_cents)}${
                    result.signup_bonus_reachable
                      ? ""
                      : " (more than you usually spend in the time allowed)"
                  }`}
            </dd>
            <dt className="text-muted-foreground">Credits and awards</dt>
            <dd>{formatUsd(result.benefits_cents)} a year at your usage</dd>
            <dt className="text-muted-foreground">First-year fee</dt>
            <dd>{formatUsd(result.first_year_fee_cents)}</dd>
          </dl>
          {result.new_programs.length > 0 ? (
            <p className="mt-3 text-sm">
              New program: {result.new_programs.map((p) => p.name).join(", ")}
            </p>
          ) : null}
          {result.pooling_unlocks.map((p) => (
            <p key={p.user_card_id} className="mt-1 text-sm">
              Your {p.card_name} would earn {p.to_program.name} instead of {p.from_program.name} (
              {signedUsd(p.extra_cents)} a year).
            </p>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

export function FitView() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const slug = params.get("card") ?? "";
  const [spending, setSpending] = useState<SpendingState>(DEFAULT_SPENDING);
  const settled = useDebouncedValue(spending, 400);
  const input = spendingInput(settled);

  const catalog = useQuery({
    queryKey: ["catalog", "cards", { sort: "name" }],
    queryFn: () =>
      unwrap(api.GET("/api/v1/catalog/cards", { params: { query: { sort: "name" } } })),
  });
  const body = "error" in input || !slug ? null : { ...input, card_slugs: [slug] };
  const fit = useQuery({
    queryKey: ["recommendations", "fit", body],
    queryFn: () =>
      body
        ? unwrap(api.POST("/api/v1/recommendations/fit", { body }))
        : Promise.reject(new Error("Nothing to analyze yet.")),
    enabled: body !== null,
    placeholderData: keepPreviousData,
  });

  const result = fit.data?.results[0];
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="fit-card">Card</Label>
          <select
            id="fit-card"
            className={SELECT_CLASS}
            value={slug}
            onChange={(e) => {
              const next = new URLSearchParams(params);
              next.set("card", e.target.value);
              router.replace(`${pathname}?${next.toString()}`);
            }}
          >
            <option value="">Choose a card</option>
            {(catalog.data?.cards ?? []).map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        {slug ? (
          <div className="flex gap-3 text-sm">
            <Link href={`/cards/${slug}`} className="underline">
              Card details
            </Link>
            <Link href={`/what-if?add=${slug}`} className="underline">
              Try it in the what-if simulator
            </Link>
          </div>
        ) : null}
      </div>
      <SpendingControls value={spending} onChange={setSpending} />
      {"error" in input && spending.source === "profile" ? (
        <p className="text-sm text-muted-foreground">{input.error}</p>
      ) : null}
      {!slug ? (
        <p className="text-sm text-muted-foreground">Choose a card to see how it fits.</p>
      ) : fit.isPending && body !== null ? (
        <Skeleton className="h-64 w-full" />
      ) : fit.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(fit.error)}
        </p>
      ) : result && fit.data ? (
        <div className="flex flex-col gap-4" aria-busy={fit.isFetching}>
          <p className="text-sm text-muted-foreground">
            {result.card.name} for {fit.data.member.name}, on {formatUsd(fit.data.spend_cents)} of{" "}
            {fit.data.spending_source === "profile" ? "yearly budget" : "spending"} from{" "}
            {formatDate(fit.data.period_start)} to {formatDate(fit.data.period_end)}.
          </p>
          {fit.data.spend_cents === 0 ? (
            <p className="text-sm">
              No spending to analyze yet. Log some spending, or enter a yearly budget above.
            </p>
          ) : null}
          <FitResultView result={result} />
          <ul className="text-xs text-muted-foreground">
            {fit.data.disclaimers.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
