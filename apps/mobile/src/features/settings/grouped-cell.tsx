/**
 * One cell of an inset grouped list rendered by a FlatList (long lists: notices, the
 * changelog). It draws the same rounded group and inset separators as `Section`, a cell at
 * a time, so the list stays virtualized.
 */
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { RADIUS, SPACE, useTheme } from "@/ui/theme";

export function GroupedCell({
  index,
  count,
  children,
}: {
  index: number;
  count: number;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  const first = index === 0;
  const last = index === count - 1;
  return (
    <View
      style={[
        styles.cell,
        { backgroundColor: colors.surface },
        first ? styles.first : null,
        last ? styles.last : null,
      ]}
    >
      {first ? null : <View style={[styles.separator, { backgroundColor: colors.separator }]} />}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  cell: { marginHorizontal: SPACE.lg, overflow: "hidden", borderCurve: "continuous" },
  first: { borderTopLeftRadius: RADIUS.section, borderTopRightRadius: RADIUS.section },
  last: { borderBottomLeftRadius: RADIUS.section, borderBottomRightRadius: RADIUS.section },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: SPACE.lg },
});
