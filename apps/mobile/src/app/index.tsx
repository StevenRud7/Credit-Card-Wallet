import { unwrap } from "@rp/api-client";
import { spacing } from "@rp/design-tokens";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { ScrollView, StyleSheet, Text } from "react-native";

import { AttributionsView, HealthView } from "@/components/api-status";
import { GenericCard } from "@/components/generic-card";
import { SampleChart } from "@/components/sample-chart";
import { Section } from "@/components/section";
import { api, API_URL } from "@/lib/api";
import { useTheme } from "@/lib/theme";

function loadable<T>(q: UseQueryResult<T>) {
  if (q.isPending) return { state: "loading" as const };
  if (q.isError) return { state: "error" as const };
  return { state: "ok" as const, data: q.data };
}

/** Phase 0 hello screen: proves the shared client, tokens and chart stack work on device. */
export default function HelloScreen() {
  const { colors } = useTheme();
  const health = useQuery({
    queryKey: ["health"],
    queryFn: () => unwrap(api.GET("/api/v1/health")),
  });
  const attributions = useQuery({
    queryKey: ["meta", "attributions"],
    queryFn: () => unwrap(api.GET("/api/v1/meta/attributions")),
  });

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Section title="API status">
        <HealthView health={loadable(health)} apiUrl={API_URL} />
      </Section>
      <Section title="Data sources & credits">
        <AttributionsView attributions={loadable(attributions)} />
      </Section>
      <Section title="Earned vs. missed">
        <SampleChart />
      </Section>
      <GenericCard name="Sapphire Preferred" issuer="Chase" network="Visa" color="#22314f" />
      <Text style={[styles.disclaimer, { color: colors.mutedForeground }]}>
        Not financial advice. Card terms change. Verify with the issuer before applying.
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing[4], gap: spacing[4] },
  disclaimer: { textAlign: "center" },
});
