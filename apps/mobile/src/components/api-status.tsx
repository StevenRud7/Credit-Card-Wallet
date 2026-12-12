import type { Attribution, HealthResponse } from "@rp/api-client";
import { spacing, typography } from "@rp/design-tokens";
import { StyleSheet, Text, View } from "react-native";

import { useTheme } from "@/lib/theme";

type Loadable<T> = { state: "loading" } | { state: "error" } | { state: "ok"; data: T };

/** Presentational: API health (data fetching lives in the screen). */
export function HealthView({
  health,
  apiUrl,
}: {
  health: Loadable<HealthResponse>;
  apiUrl: string;
}) {
  const { colors } = useTheme();
  const muted = { color: colors.mutedForeground };
  if (health.state === "loading") return <Text style={muted}>Checking {apiUrl}…</Text>;
  if (health.state === "error") {
    return (
      <Text style={{ color: colors.destructive }}>
        Can&apos;t reach the API at {apiUrl}. Is it running? On a phone, set EXPO_PUBLIC_API_URL to
        your computer&apos;s LAN IP.
      </Text>
    );
  }
  const { data } = health;
  return (
    <View style={styles.gap}>
      <Text
        style={[
          styles.status,
          { color: data.status === "ok" ? colors.success : colors.destructive },
        ]}
      >
        {data.status === "ok" ? "Connected" : "Degraded"}
      </Text>
      <Text style={muted}>
        v{data.version} · {data.app_env} · auth: {data.auth_mode}
      </Text>
      {Object.entries(data.checks).map(([name, status]) => (
        <Text key={name} style={{ color: colors.cardForeground }}>
          {name}: {status}
        </Text>
      ))}
    </View>
  );
}

/** Presentational: data sources & credits. */
export function AttributionsView({
  attributions,
}: {
  attributions: Loadable<{ attributions: Attribution[]; disclaimer: string }>;
}) {
  const { colors } = useTheme();
  if (attributions.state === "loading") {
    return <Text style={{ color: colors.mutedForeground }}>Loading…</Text>;
  }
  if (attributions.state === "error") {
    return <Text style={{ color: colors.destructive }}>Couldn&apos;t load data sources.</Text>;
  }
  const { attributions: items, disclaimer } = attributions.data;
  return (
    <View style={styles.gap}>
      <Text style={{ color: colors.mutedForeground }}>{disclaimer}</Text>
      {items.length === 0 ? (
        <Text style={{ color: colors.cardForeground }}>
          No third-party data sources are in use yet.
        </Text>
      ) : (
        items.map((a) => (
          <Text key={a.slug} style={{ color: colors.cardForeground }}>
            {a.upstream_name} — {a.license}
            {a.modified ? " (modified)" : ""}
          </Text>
        ))
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: spacing[1] },
  status: { fontSize: typography.fontSize.base, fontWeight: typography.fontWeight.semibold },
});
