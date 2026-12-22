/**
 * A scrolling screen under a native large-title header. The header and tab bar float over
 * the content (iOS 26 scroll edge effect), so insets come from the system.
 */
import { useState, type ReactNode } from "react";
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";

import { Disclaimer } from "@/ui/disclaimer";
import { SPACE } from "@/ui/theme";

export interface ScreenProps {
  children: ReactNode;
  /** Pull to refresh: return the refetch promise(s). */
  onRefresh?: () => Promise<unknown>;
  /** Show the "Not financial advice" line at the bottom (every money screen). */
  disclaimer?: boolean | "issuer";
  contentStyle?: StyleProp<ViewStyle>;
}

export function Screen({ children, onRefresh, disclaimer = false, contentStyle }: ScreenProps) {
  const [refreshing, setRefreshing] = useState(false);
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      contentContainerStyle={[styles.content, contentStyle]}
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void onRefresh().finally(() => {
                setRefreshing(false);
              });
            }}
          />
        ) : undefined
      }
    >
      {children}
      {disclaimer ? (
        <View style={styles.disclaimer}>
          <Disclaimer issuer={disclaimer === "issuer"} />
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: SPACE.lg,
    paddingTop: SPACE.sm,
    paddingBottom: SPACE.section * 2,
    gap: SPACE.xxl,
  },
  disclaimer: { marginTop: -SPACE.md },
});
