import { StyleSheet, View } from "react-native";

import { Txt } from "@/ui/text";
import { RADIUS, SPACE, useTheme } from "@/ui/theme";

export type Tone = "neutral" | "tint" | "success" | "warning" | "destructive";

/** A small capsule label ("Apple Pay", "At risk"). Color always comes with words. */
export function Badge({ label, tone = "neutral" }: { label: string; tone?: Tone }) {
  const { colors } = useTheme();
  const bg = {
    neutral: colors.fill,
    tint: colors.tintSoft,
    success: colors.successSoft,
    warning: colors.warningSoft,
    destructive: colors.destructiveSoft,
  }[tone];
  const fg = {
    neutral: colors.secondaryLabel,
    tint: colors.tint,
    success: colors.success,
    warning: colors.warning,
    destructive: colors.destructive,
  }[tone];
  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <Txt variant="caption1" weight="600" style={{ color: fg }} numberOfLines={1}>
        {label}
      </Txt>
    </View>
  );
}

/** A progress meter (minimum spend, credits used). `value` is 0..100. */
export function Meter({
  value,
  label,
  tone = "tint",
}: {
  value: number;
  label: string;
  tone?: Tone;
}) {
  const { colors } = useTheme();
  const clamped = Math.max(0, Math.min(100, value));
  const fill =
    tone === "success"
      ? colors.success
      : tone === "warning"
        ? colors.warning
        : tone === "destructive"
          ? colors.destructive
          : colors.tint;
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(clamped) }}
      style={[styles.track, { backgroundColor: colors.fill }]}
    >
      <View style={[styles.fill, { width: `${clamped}%`, backgroundColor: fill }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: "flex-start",
    // Never wider than its container (a long label truncates on its one line).
    maxWidth: "100%",
    flexShrink: 1,
    paddingHorizontal: SPACE.sm,
    paddingVertical: 3,
    borderRadius: RADIUS.capsule,
  },
  track: { height: 8, borderRadius: RADIUS.capsule, overflow: "hidden" },
  fill: { height: "100%", borderRadius: RADIUS.capsule },
});
