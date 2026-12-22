import type { components } from "@rp/api-client";
import { formatUsd } from "@rp/shared/format";
import { StyleSheet, View } from "react-native";
import { CartesianChart, StackedBar } from "victory-native";

import { Txt } from "@/ui/text";
import { SPACE, useTheme } from "@/ui/theme";

type Group = components["schemas"]["RewardGroup"];

const MONTH = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });

/** "2026-11" -> "Nov". */
function monthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  if (!y || !m) return key;
  return MONTH.format(new Date(Date.UTC(y, m - 1, 1)));
}

/** Earned (green) stacked under missed (orange), one bar per month. */
export function RewardsChart({ groups }: { groups: Group[] }) {
  const { chart } = useTheme();
  const data = groups.map((g, i) => ({
    i,
    earned: Math.max(0, g.earned_cents) / 100,
    missed: Math.max(0, g.missed_cents) / 100,
  }));
  const summary = groups
    .map(
      (g) =>
        `${monthLabel(g.key)}: ${formatUsd(g.earned_cents)} earned, ${formatUsd(g.missed_cents)} missed`,
    )
    .join(". ");
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={`Rewards by month. ${summary}`}>
      <View style={styles.chart}>
        <CartesianChart
          data={data}
          xKey="i"
          yKeys={["earned", "missed"]}
          domainPadding={{ left: 18, right: 18, top: 8 }}
        >
          {({ points, chartBounds }) => (
            <StackedBar
              points={[points.earned, points.missed]}
              chartBounds={chartBounds}
              colors={[chart.earned, chart.missed]}
              innerPadding={0.35}
              barOptions={({ isTop }) => ({
                roundedCorners: isTop ? { topLeft: 4, topRight: 4 } : undefined,
              })}
            />
          )}
        </CartesianChart>
      </View>
      <View style={styles.axis}>
        {groups.map((g) => (
          <Txt key={g.key} variant="caption2" color="secondaryLabel" center style={styles.tick}>
            {monthLabel(g.key)}
          </Txt>
        ))}
      </View>
      <View style={styles.legend}>
        <Legend color={chart.earned} label="Earned" />
        <Legend color={chart.missed} label="Missed" />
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
  axis: { flexDirection: "row", paddingHorizontal: 12 },
  tick: { flex: 1 },
  legend: { flexDirection: "row", gap: SPACE.lg, marginTop: SPACE.sm },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  swatch: { width: 10, height: 10, borderRadius: 3 },
});
