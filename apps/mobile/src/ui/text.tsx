/**
 * Text in the iOS type ramp (San Francisco sizes and weights). Sizes scale with Dynamic Type;
 * `maxFontSizeMultiplier` keeps dense numbers from overflowing at the largest sizes.
 */
import type { ReactNode } from "react";
import { StyleSheet, Text as RNText, type TextProps, type TextStyle } from "react-native";

import { useTheme, type Palette } from "@/ui/theme";

export const TYPE = {
  largeTitle: { fontSize: 34, lineHeight: 41, fontWeight: "700", letterSpacing: 0.4 },
  title1: { fontSize: 28, lineHeight: 34, fontWeight: "700", letterSpacing: 0.38 },
  title2: { fontSize: 22, lineHeight: 28, fontWeight: "700", letterSpacing: -0.26 },
  title3: { fontSize: 20, lineHeight: 25, fontWeight: "600", letterSpacing: -0.45 },
  headline: { fontSize: 17, lineHeight: 22, fontWeight: "600", letterSpacing: -0.43 },
  body: { fontSize: 17, lineHeight: 22, fontWeight: "400", letterSpacing: -0.43 },
  callout: { fontSize: 16, lineHeight: 21, fontWeight: "400", letterSpacing: -0.31 },
  subheadline: { fontSize: 15, lineHeight: 20, fontWeight: "400", letterSpacing: -0.23 },
  footnote: { fontSize: 13, lineHeight: 18, fontWeight: "400", letterSpacing: -0.08 },
  caption1: { fontSize: 12, lineHeight: 16, fontWeight: "400", letterSpacing: 0 },
  caption2: { fontSize: 11, lineHeight: 13, fontWeight: "400", letterSpacing: 0.06 },
} as const satisfies Record<string, TextStyle>;

export type TextVariant = keyof typeof TYPE;
export type TextColor = Extract<
  keyof Palette,
  "label" | "secondaryLabel" | "tertiaryLabel" | "tint" | "success" | "warning" | "destructive"
>;

export interface TxtProps extends TextProps {
  variant?: TextVariant;
  color?: TextColor;
  weight?: TextStyle["fontWeight"];
  /** Tabular figures, for money and counts that line up. */
  numeric?: boolean;
  center?: boolean;
  children?: ReactNode;
}

export function Txt({
  variant = "body",
  color = "label",
  weight,
  numeric,
  center,
  style,
  maxFontSizeMultiplier = 2,
  ...rest
}: TxtProps) {
  const { colors } = useTheme();
  return (
    <RNText
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      style={[
        TYPE[variant],
        { color: colors[color] },
        weight ? { fontWeight: weight } : null,
        numeric ? styles.numeric : null,
        center ? styles.center : null,
        style,
      ]}
      {...rest}
    />
  );
}

const styles = StyleSheet.create({
  numeric: { fontVariant: ["tabular-nums"] },
  center: { textAlign: "center" },
});
