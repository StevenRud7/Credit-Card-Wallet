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
import { formatUsd } from "@/lib/format";
import { overlapSplit, sharePct, type FitResult } from "@/lib/recommendations";

/*
 * Overlap visual prototypes (brief 12 and 17.8). All three draw the same fit output:
 * per category, the spending the candidate wins vs. the spending your cards already
 * handle as well or better. The user picks one at /dev/overlap.
 */

const WON = "var(--chart-1)";
const KEPT = "var(--chart-3)";

function Legend({ candidate }: { candidate: string }) {
  return (
    <ul className="flex flex-wrap gap-4 text-xs text-muted-foreground">
      <li className="flex items-center gap-1.5">
        <span aria-hidden className="size-2.5 rounded-sm" style={{ background: WON }} />
        {candidate} beats your cards
      </li>
      <li className="flex items-center gap-1.5">
        <span aria-hidden className="size-2.5 rounded-sm" style={{ background: KEPT }} />
        Your cards already do as well (overlap)
      </li>
    </ul>
  );
}

/** A: one stacked bar of all spending, one segment per category, split won / overlap. */
export function OverlapShareBar({ result }: { result: FitResult }) {
  const split = overlapSplit(result.categories);
  if (split.totalCents === 0) {
    return <p className="text-sm text-muted-foreground">No spending to compare yet.</p>;
  }
  const segments = result.categories
    .filter((c) => c.spend_cents > 0)
    .flatMap((c) => [
      { key: `${c.category.slug}-won`, c, cents: c.won_cents, won: true },
      { key: `${c.category.slug}-kept`, c, cents: c.spend_cents - c.won_cents, won: false },
    ])
    .filter((s) => s.cents > 0)
    .sort((a, b) => Number(b.won) - Number(a.won));
  return (
    <figure className="flex flex-col gap-3">
      <figcaption className="text-sm">
        <span className="font-semibold">{result.overlap_pct}% overlap</span>: {result.card.name}{" "}
        beats your current best card on {formatUsd(split.wonCents)} of {formatUsd(split.totalCents)}{" "}
        in spending.
      </figcaption>
      <div className="flex h-8 w-full gap-0.5 overflow-hidden rounded-md" role="list">
        {segments.map((s) => (
          <div
            key={s.key}
            role="listitem"
            title={`${s.c.category.name}: ${formatUsd(s.cents)} ${s.won ? "won" : "overlap"}`}
            aria-label={`${s.c.category.name}, ${formatUsd(s.cents)}, ${
              s.won ? "the new card wins" : "overlap"
            }`}
            className="h-full min-w-0.5 first:rounded-l-md last:rounded-r-md"
            style={{
              flexGrow: s.cents,
              flexBasis: 0,
              background: s.won ? WON : KEPT,
            }}
          />
        ))}
      </div>
      <Legend candidate={result.card.name} />
      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        <div>
          <dt className="font-medium">Adds value on</dt>
          <dd className="text-muted-foreground">
            {split.newCategories.length
              ? split.newCategories
                  .map((c) => `${c.category.name} (${sharePct(c.won_cents, c.spend_cents)}%)`)
                  .join(", ")
              : "Nothing"}
          </dd>
        </div>
        <div>
          <dt className="font-medium">Already covered</dt>
          <dd className="text-muted-foreground">
            {split.coveredCategories.map((c) => c.category.name).join(", ") || "Nothing"}
          </dd>
        </div>
      </dl>
    </figure>
  );
}

/** B: a two-circle (Venn-style) diagram; the shared area grows with the overlap %. */
export function OverlapVenn({ result }: { result: FitResult }) {
  const split = overlapSplit(result.categories);
  const overlap = Number(result.overlap_pct) / 100;
  const r = 70;
  // Centers move together as overlap grows: 0% -> just touching, 100% -> the same circle.
  const distance = 2 * r * (1 - overlap);
  const cx1 = 160 - distance / 2;
  const cx2 = 160 + distance / 2;
  const names = (list: typeof split.newCategories) =>
    list
      .slice(0, 4)
      .map((c) => c.category.name)
      .join(", ") + (list.length > 4 ? ` +${list.length - 4}` : "");
  return (
    <figure className="flex flex-col gap-3">
      <svg
        viewBox="0 0 320 180"
        className="w-full max-w-md"
        role="img"
        aria-label={`${result.overlap_pct}% of your spending overlaps with your current cards`}
      >
        <circle
          cx={cx1}
          cy={90}
          r={r}
          fill={KEPT}
          fillOpacity={0.35}
          stroke={KEPT}
          strokeWidth={2}
        />
        <circle cx={cx2} cy={90} r={r} fill={WON} fillOpacity={0.35} stroke={WON} strokeWidth={2} />
        <text
          x={160}
          y={86}
          textAnchor="middle"
          className="fill-foreground text-[15px] font-semibold"
        >
          {result.overlap_pct}%
        </text>
        <text x={160} y={104} textAnchor="middle" className="fill-muted-foreground text-[10px]">
          overlap
        </text>
        <text x={Math.max(8, cx1 - r)} y={14} className="fill-foreground text-[11px]">
          Your cards
        </text>
        <text
          x={Math.min(312, cx2 + r)}
          y={14}
          textAnchor="end"
          className="fill-foreground text-[11px]"
        >
          {result.card.name}
        </text>
      </svg>
      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        <div>
          <dt className="font-medium">Only {result.card.name} improves</dt>
          <dd className="text-muted-foreground">{names(split.newCategories) || "Nothing"}</dd>
        </div>
        <div>
          <dt className="font-medium">Both cover</dt>
          <dd className="text-muted-foreground">{names(split.coveredCategories) || "Nothing"}</dd>
        </div>
      </dl>
    </figure>
  );
}

const matrixConfig = {
  now: { label: "Your best card now", color: KEPT },
  with: { label: "With the new card", color: WON },
} satisfies ChartConfig;

/** C: a category matrix of value per dollar, now vs. with the card (top 8 categories). */
export function OverlapMatrix({ result }: { result: FitResult }) {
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
      <figcaption className="text-sm">
        Cents earned per dollar by category (largest spending first). Where the bars match, the card
        overlaps your wallet.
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
    </figure>
  );
}
