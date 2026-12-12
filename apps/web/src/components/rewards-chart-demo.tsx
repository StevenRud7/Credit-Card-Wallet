"use client";

import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { formatUsd } from "@/lib/format";

// SAMPLE DATA ONLY. Phase 1 replaces this with GET /rewards/summary (chart-ready series
// shaped by the backend; the web only draws them).
const SAMPLE = [
  { month: "Jul", earned_cents: 4120, missed_cents: 860 },
  { month: "Aug", earned_cents: 5310, missed_cents: 420 },
  { month: "Sep", earned_cents: 3980, missed_cents: 1290 },
  { month: "Oct", earned_cents: 6240, missed_cents: 310 },
  { month: "Nov", earned_cents: 5770, missed_cents: 640 },
];

const chartConfig = {
  earned_cents: { label: "Earned", color: "var(--chart-earned)" },
  missed_cents: { label: "Missed", color: "var(--chart-missed)" },
} satisfies ChartConfig;

export function RewardsChartDemo() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Earned vs. missed</CardTitle>
        <CardDescription>Sample data, for layout only</CardDescription>
      </CardHeader>
      <CardContent>
        <ChartContainer config={chartConfig} className="min-h-56 w-full">
          <BarChart accessibilityLayer data={SAMPLE}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="month" tickLine={false} axisLine={false} />
            <YAxis
              tickLine={false}
              axisLine={false}
              width={56}
              tickFormatter={(v: number) => formatUsd(v)}
            />
            <ChartTooltip content={<ChartTooltipContent />} />
            <ChartLegend content={<ChartLegendContent />} />
            <Bar dataKey="earned_cents" stackId="r" fill="var(--color-earned_cents)" />
            <Bar
              dataKey="missed_cents"
              stackId="r"
              fill="var(--color-missed_cents)"
              radius={[4, 4, 0, 0]}
            />
          </BarChart>
        </ChartContainer>
      </CardContent>
    </Card>
  );
}
