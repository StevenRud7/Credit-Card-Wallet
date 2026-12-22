/**
 * Liquid Glass, used the way Apple's HIG asks: only for the floating control layer (tab
 * bar, toolbars, sheets and header buttons come from the system), plus small controls that
 * float over rich visuals such as the card art. Never for content. Falls back to a system
 * blur on iOS before 26, a solid surface when Reduce Transparency is on, and a plain
 * surface on Android.
 */
import { BlurView } from "expo-blur";
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from "expo-glass-effect";
import type { ReactNode } from "react";
import {
  Platform,
  StyleSheet,
  View,
  type ColorValue,
  type StyleProp,
  type ViewStyle,
} from "react-native";

import { useReduceTransparency } from "@/ui/a11y";
import { useTheme } from "@/ui/theme";

/** True when real Liquid Glass can render (iOS 26+, API present). Checked once. */
export const HAS_LIQUID_GLASS: boolean =
  Platform.OS === "ios" && isLiquidGlassAvailable() && isGlassEffectAPIAvailable();

export interface GlassProps {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** "regular" for controls over mixed content; "clear" only over rich visuals (card art). */
  variant?: "regular" | "clear";
  /** A tint for a prominent control (sparingly: one per screen). */
  tint?: ColorValue;
  /** Responds to touch with the glass highlight (for pressable controls). */
  interactive?: boolean;
}

export function Glass({ children, style, variant = "regular", tint, interactive }: GlassProps) {
  const { colors, dark } = useTheme();
  const reduce = useReduceTransparency();
  if (HAS_LIQUID_GLASS && !reduce) {
    return (
      <GlassView
        glassEffectStyle={variant}
        tintColor={tint}
        isInteractive={interactive}
        style={[styles.clip, style]}
      >
        {children}
      </GlassView>
    );
  }
  if (Platform.OS === "ios" && !reduce && tint === undefined) {
    return (
      <BlurView
        intensity={80}
        tint={dark ? "systemChromeMaterialDark" : "systemChromeMaterialLight"}
        style={[styles.clip, style]}
      >
        {children}
      </BlurView>
    );
  }
  return (
    <View
      style={[
        styles.clip,
        styles.solid,
        { backgroundColor: tint ?? colors.surface, borderColor: colors.separator },
        style,
      ]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: "hidden" },
  solid: { borderWidth: StyleSheet.hairlineWidth },
});
