import { CartesianChart, StackedBar } from "victory-native";
import { StyleSheet, Text, View } from "react-native";

import { useTheme } from "@/lib/theme";

// SAMPLE DATA ONLY, proving Victory Native + Skia + Reanimated render. Phase 3 uses the
// backend's chart-ready series from GET /rewards/summary.
const SAMPLE = [
  { month: 7, earned: 41.2, missed: 8.6 },
  { month: 8, earned: 53.1, missed: 4.2 },
  { month: 9, earned: 39.8, missed: 12.9 },
  { month: 10, earned: 62.4, missed: 3.1 },
  { month: 11, earned: 57.7, missed: 6.4 },
];

export function SampleChart() {
  const { chart, colors } = useTheme();
  return (
    <View>
      <View style={styles.chart} accessibilityLabel="Sample chart of rewards earned versus missed">
        <CartesianChart
          data={SAMPLE}
          xKey="month"
          yKeys={["earned", "missed"]}
          domainPadding={{ left: 24, right: 24 }}
        >
          {({ points, chartBounds }) => (
            <StackedBar
              points={[points.earned, points.missed]}
              chartBounds={chartBounds}
              colors={[chart.earned, chart.missed]}
              innerPadding={0.4}
            />
          )}
        </CartesianChart>
      </View>
      <Text style={{ color: colors.mutedForeground }}>
        Earned (green) vs. missed (amber), sample data
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({ chart: { height: 180 } });
