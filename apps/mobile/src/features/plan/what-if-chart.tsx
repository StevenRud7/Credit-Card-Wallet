import type { components } from "@rp/api-client";
import { formatUsd } from "@rp/shared/format";
import { StyleSheet, View } from "react-native";
import { BarGroup, CartesianChart } from "victory-native";

import { Txt } from "@/ui/text";
import { SPACE, useTheme } from "@/ui/theme";

type Gain = components["schemas"]["CategoryGain"];

/**
 * Yearly rewards by category, now vs. what if: two bars per category that changes (up to
 * five, largest change first). Labels are Txt (Dynamic Type), not axis fonts; VoiceOver
 * reads the same figures as a sentence.
 */
export function WhatIfChart({ gains }: { gains: readonly Gain[] }) {
  const { chart } = useTheme();
  const rows = [...gains]
    .sort((a, b) => Math.abs(b.gain_cents) - Math.abs(a.gain_cents))
    .slice(0, 5);
  if (rows.length === 0) return null;
  const now = chart.series[2];
  const next = chart.series[0];
  const data = rows.map((g, i) => ({
    i,
    now: Math.max(0, g.before_cents) / 100,
    next: Math.max(0, g.after_cents) / 100,
  }));
  const summary = rows
    .map(
      (g) =>
        `${g.category.name}: ${formatUsd(g.before_cents)} now, ${formatUsd(g.after_cents)} with the change`,
    )
    .join(". ");
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Yearly rewards by category. ${summary}`}
    >
      <View style={styles.chart}>
        <CartesianChart
          data={data}
          xKey="i"
          yKeys={["now", "next"]}
          domain={{ y: [0] }}
          domainPadding={{ left: 28, right: 28, top: 8 }}
        >
          {({ points, chartBounds }) => (
            <BarGroup
              chartBounds={chartBounds}
              betweenGroupPadding={0.35}
              withinGroupPadding={0.15}
              roundedCorners={{ topLeft: 4, topRight: 4 }}
            >
              <BarGroup.Bar points={points.now} color={now} />
              <BarGroup.Bar points={points.next} color={next} />
            </BarGroup>
          )}
        </CartesianChart>
      </View>
      <View style={styles.axis}>
        {rows.map((g) => (
          <Txt
            key={g.category.slug}
            variant="caption2"
            color="secondaryLabel"
            center
            numberOfLines={2}
            style={styles.tick}
          >
            {g.category.name}
          </Txt>
        ))}
      </View>
      <View style={styles.legend}>
        <Legend color={now} label="Now" />
        <Legend color={next} label="What if" />
      </View>
    </View>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.swatch, { backgroundColor: color }]} />
      <Txt variant="footnote" color="secondaryLabel">
        {label}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  chart: { height: 168 },
  axis: { flexDirection: "row", paddingHorizontal: 8 },
  tick: { flex: 1 },
  legend: { flexDirection: "row", gap: SPACE.lg, marginTop: SPACE.sm },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  swatch: { width: 10, height: 10, borderRadius: 3 },
});
