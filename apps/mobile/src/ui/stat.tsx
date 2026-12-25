import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Txt, type TextColor } from "@/ui/text";
import { RADIUS, SPACE, useTheme } from "@/ui/theme";

/** A big number with a label, in a tile (Health/Fitness summary style). */
export function Stat({
  label,
  value,
  note,
  color = "label",
  children,
}: {
  label: string;
  value: string;
  note?: string;
  color?: TextColor;
  children?: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={`${label}: ${value}${note ? `. ${note}` : ""}`}
      style={[styles.tile, { backgroundColor: colors.surface }]}
    >
      <Txt variant="footnote" color="secondaryLabel" weight="500">
        {label}
      </Txt>
      <Txt variant="title2" color={color} numeric adjustsFontSizeToFit numberOfLines={1}>
        {value}
      </Txt>
      {note ? (
        <Txt variant="caption1" color="secondaryLabel">
          {note}
        </Txt>
      ) : null}
      {children}
    </View>
  );
}

/** Two or more stats side by side. */
export function StatRow({ children }: { children: ReactNode }) {
  return <View style={styles.row}>{children}</View>;
}

const styles = StyleSheet.create({
  tile: {
    flex: 1,
    minWidth: 0,
    borderRadius: RADIUS.tile,
    borderCurve: "continuous",
    padding: SPACE.lg,
    gap: 2,
  },
  row: { flexDirection: "row", gap: SPACE.md },
});
