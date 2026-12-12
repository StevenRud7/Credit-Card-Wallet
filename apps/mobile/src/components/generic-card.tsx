import { Canvas, LinearGradient, RoundedRect, vec } from "@shopify/react-native-skia";
import {
  CARD_ASPECT_RATIO,
  cardVisualColors,
  radius,
  spacing,
  typography,
} from "@rp/design-tokens";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";

export interface GenericCardProps {
  name: string;
  issuer: string;
  network: string;
  /** Hex color from the card's catalog `color` field. */
  color: string;
}

/**
 * OUR generic card visual (ground rule 4), drawn with Skia: a gradient from `color`, plus
 * name, issuer and network as text. Never issuer art or logos. Same colors as the web.
 */
export function GenericCard({ name, issuer, network, color }: GenericCardProps) {
  const { from, to, text } = cardVisualColors(color);
  const [width, setWidth] = useState(0);
  const height = width / CARD_ASPECT_RATIO;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`${name} by ${issuer}, ${network}`}
      onLayout={(e) => {
        setWidth(e.nativeEvent.layout.width);
      }}
      style={[styles.card, { aspectRatio: CARD_ASPECT_RATIO }]}
    >
      {width > 0 ? (
        <Canvas style={StyleSheet.absoluteFill}>
          <RoundedRect x={0} y={0} width={width} height={height} r={radius.card}>
            <LinearGradient start={vec(0, 0)} end={vec(width, height)} colors={[from, to]} />
          </RoundedRect>
        </Canvas>
      ) : null}
      <Text style={[styles.issuer, { color: text }]}>{issuer}</Text>
      <View style={styles.bottom}>
        <Text style={[styles.name, { color: text }]}>{name}</Text>
        <Text style={[styles.network, { color: text }]}>{network.toUpperCase()}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { width: "100%", padding: spacing[5], justifyContent: "space-between" },
  issuer: { fontSize: typography.fontSize.sm, fontWeight: typography.fontWeight.medium },
  bottom: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end" },
  name: {
    fontSize: typography.fontSize.lg,
    fontWeight: typography.fontWeight.semibold,
    flexShrink: 1,
  },
  network: {
    fontSize: typography.fontSize.xs,
    fontWeight: typography.fontWeight.semibold,
    letterSpacing: 1,
  },
});
