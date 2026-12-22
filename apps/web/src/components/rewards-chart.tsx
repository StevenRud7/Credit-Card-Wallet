"use client";

import type { components } from "@rp/api-client";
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

type Group = components["schemas"]["RewardGroup"];

const chartConfig = {
  earned_cents: { label: "Earned", color: "var(--chart-earned)" },
  missed_cents: { label: "Missed", color: "var(--chart-missed)" },
} satisfies ChartConfig;

/** Earned vs. missed per month, stacked. The backend shapes the series; we only draw. */
export function RewardsChart({ groups }: { groups: Group[] }) {
  return (
    <ChartContainer config={chartConfig} className="aspect-auto h-64 w-full sm:h-72">
      <BarChart accessibilityLayer data={groups}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" tickLine={false} axisLine={false} />
        <YAxis
          tickLine={false}
          axisLine={false}
          width={64}
          tickFormatter={(v: number) => formatUsd(v)}
        />
        <ChartTooltip
          content={
            <ChartTooltipContent
              formatter={(value, name) => (
                <span className="flex w-full justify-between gap-4">
                  <span className="text-muted-foreground">
                    {chartConfig[name as keyof typeof chartConfig].label}
                  </span>
                  <span className="font-medium tabular-nums">{formatUsd(Number(value))}</span>
                </span>
              )}
            />
          }
        />
        <ChartLegend content={<ChartLegendContent />} />
        <Bar
          dataKey="earned_cents"
          stackId="r"
          fill="var(--color-earned_cents)"
          isAnimationActive={false}
        />
        <Bar
          dataKey="missed_cents"
          stackId="r"
          fill="var(--color-missed_cents)"
          radius={[4, 4, 0, 0]}
          isAnimationActive={false}
        />
      </BarChart>
    </ChartContainer>
  );
}
