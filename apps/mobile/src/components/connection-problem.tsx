import { ActivityIndicator, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { API_URL } from "@/lib/api";
import { Button } from "@/ui/button";
import { Icon } from "@/ui/icon";
import { Txt } from "@/ui/text";
import { SPACE, useTheme } from "@/ui/theme";

/** Shown while the launch check runs, so the app is never a blank screen. */
export function Connecting() {
  const { colors } = useTheme();
  return (
    <View
      style={[styles.fill, styles.center, { backgroundColor: colors.background }]}
      accessible
      accessibilityLabel="Connecting"
    >
      <ActivityIndicator size="large" />
      <Txt variant="subheadline" color="secondaryLabel" center>
        Connecting…
      </Txt>
    </View>
  );
}

/** Shown at launch when the API can't be reached (common on a dev phone off Wi-Fi). */
export function ConnectionProblem({ onRetry, problem }: { onRetry: () => void; problem?: string }) {
  const { colors } = useTheme();
  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: colors.background }]}>
      <View style={styles.body}>
        <Icon
          name={{ ios: "wifi.exclamationmark", android: "wifi_off" }}
          size={48}
          color={colors.secondaryLabel}
          weight="regular"
        />
        <Txt variant="title2" center>
          Can&apos;t reach the server
        </Txt>
        <Txt variant="subheadline" color="secondaryLabel" center>
          {__DEV__
            ? `The app is looking for the API at ${API_URL}. Start it on your computer, and keep your phone on the same Wi-Fi.`
            : "Check your connection and try again."}
        </Txt>
        {__DEV__ && problem ? (
          <Txt variant="footnote" color="secondaryLabel" center selectable>
            {problem}
          </Txt>
        ) : null}
        <Button title="Try again" onPress={onRetry} size="large" />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center", gap: SPACE.md },
  body: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    gap: SPACE.md,
    padding: SPACE.xxl,
  },
});
