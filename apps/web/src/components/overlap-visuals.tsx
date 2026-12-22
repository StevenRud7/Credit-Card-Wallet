"use client";

import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { formatUsd } from "@rp/shared/format";
import { overlapSplit, sharePct, type FitResult } from "@rp/shared/recommendations";

/*
 * The overlap visual (brief 12 and 17.8; design C was chosen): cents earned per dollar by
 * category, your best card now vs. with the candidate, with the summary of where the
 * candidate adds value and what your cards already cover.
 */

const WON = "var(--chart-1)";
const KEPT = "var(--chart-3)";

const matrixConfig = {
  now: { label: "Your best card now", color: KEPT },
  with: { label: "With the new card", color: WON },
} satisfies ChartConfig;

/** Value per dollar by category, now vs. with the card (top 8 categories), with the summary. */
export function OverlapChart({ result }: { result: FitResult }) {
  const split = overlapSplit(result.categories);
  const rows = result.categories
    .filter((c) => c.spend_cents > 0)
    .slice(0, 8)
    .map((c) => ({
      category: c.category.name,
      now: Number(((c.before_cents * 100) / c.spend_cents).toFixed(2)),
      with: Number(((c.after_cents * 100) / c.spend_cents).toFixed(2)),
      spend: c.spend_cents,
    }));
  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">No spending to compare yet.</p>;
  }
  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="flex flex-col gap-1 text-sm">
        <span>
          <span className="font-semibold">{result.overlap_pct}% overlap</span>: {result.card.name}{" "}
          beats your current best card on {formatUsd(split.wonCents)} of{" "}
          {formatUsd(split.totalCents)} in spending.
        </span>
        <span className="text-muted-foreground">
          Cents earned per dollar by category (largest spending first). Where the bars match, the
          card overlaps your wallet.
        </span>
      </figcaption>
      <ChartContainer
        config={matrixConfig}
        className="aspect-auto w-full"
        style={{ height: rows.length * 44 + 60 }}
      >
        <BarChart accessibilityLayer data={rows} layout="vertical" barGap={2} margin={{ left: 8 }}>
          <CartesianGrid horizontal={false} />
          <XAxis
            type="number"
            tickLine={false}
            axisLine={false}
            tickFormatter={(v: number) => `${v}¢`}
          />
          <YAxis type="category" dataKey="category" tickLine={false} axisLine={false} width={110} />
          <ChartTooltip
            content={
              <ChartTooltipContent
                formatter={(value, name) => (
                  <span className="flex w-full justify-between gap-4">
                    <span className="text-muted-foreground">
                      {matrixConfig[name as keyof typeof matrixConfig].label}
                    </span>
                    <span className="font-medium tabular-nums">
                      {Number(value).toFixed(1)}¢ / $
                    </span>
                  </span>
                )}
              />
            }
          />
          <ChartLegend content={<ChartLegendContent />} />
          <Bar dataKey="now" fill="var(--color-now)" radius={[0, 4, 4, 0]} />
          <Bar dataKey="with" fill="var(--color-with)" radius={[0, 4, 4, 0]} />
        </BarChart>
      </ChartContainer>
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="font-medium">Adds value on</dt>
          <dd className="text-muted-foreground">
            {split.newCategories.length
              ? split.newCategories
                  .map(
                    (c) =>
                      `${c.category.name} (+${formatUsd(c.gain_cents)}, ${result.card.name} wins ${sharePct(c.won_cents, c.spend_cents)}% of it)`,
                  )
                  .join("; ")
              : "Nothing: your cards already do as well everywhere."}
          </dd>
        </div>
        <div>
          <dt className="font-medium">Already covered</dt>
          <dd className="text-muted-foreground">
            {split.coveredCategories.length
              ? split.coveredCategories
                  .map((c) =>
                    c.best_before
                      ? `${c.category.name} (${c.best_before} is as good or better)`
                      : c.category.name,
                  )
                  .join("; ")
              : "Nothing"}
          </dd>
        </div>
      </dl>
    </figure>
  );
}
