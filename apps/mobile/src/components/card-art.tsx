/**
 * OUR generic card visual (ground rule 4), drawn with Skia from the same theme as the web
 * (@rp/shared/card-themes): issuer style, material (matte, satin, metal, titanium), glows,
 * pattern and sheen. Name, issuer and network are text. Never issuer art or logos.
 */
import {
  Canvas,
  Group,
  ImageSVG,
  LinearGradient,
  RadialGradient,
  Path,
  Rect,
  Skia,
  vec,
} from "@shopify/react-native-skia";
import { CARD_ASPECT_RATIO } from "@rp/design-tokens";
import { cardTheme, PATTERN_SIZE, patternSvg, type CardTheme } from "@rp/shared/card-themes";
import { useMemo, useState, type ReactNode } from "react";
import {
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from "react-native";

import { Icon } from "@/ui/icon";

export interface CardArtProps {
  name: string;
  issuer: string;
  network: string;
  color: string;
  annualFeeCents?: number | null;
  nickname?: string | null;
  /** "sm" is a thumbnail for list rows (no text). */
  size?: "sm" | "md";
  style?: StyleProp<ViewStyle>;
  /** Small glass controls laid over the art (top right). */
  overlay?: ReactNode;
}

function gradientLine(angle: number, w: number, h: number) {
  const rad = (angle * Math.PI) / 180;
  const dx = Math.sin(rad);
  const dy = -Math.cos(rad);
  const half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
  return {
    start: vec(w / 2 - dx * half, h / 2 - dy * half),
    end: vec(w / 2 + dx * half, h / 2 + dy * half),
  };
}

function alpha(hex: string, a: number): string {
  const v = Math.round(Math.max(0, Math.min(1, a)) * 255)
    .toString(16)
    .padStart(2, "0");
  return `${hex}${v}`;
}

function CardCanvas({
  theme,
  width,
  height,
  radius,
}: {
  theme: CardTheme;
  width: number;
  height: number;
  radius: number;
}) {
  const svg = useMemo(() => Skia.SVG.MakeFromString(patternSvg(theme)), [theme]);
  const base = gradientLine(theme.angle, width, height);
  const sheen = gradientLine(115, width, height);
  const far = Math.hypot(width, height);
  // Brushed metal: fine light and dark vertical lines (as the web's repeating gradient).
  const streaks = useMemo(() => {
    if (theme.material !== "metal") return null;
    const light = Skia.PathBuilder.Make();
    const dark = Skia.PathBuilder.Make();
    for (let x = 0; x < width; x += 6) {
      light.addRect(Skia.XYWHRect(x, 0, 1, height));
      dark.addRect(Skia.XYWHRect(x + 3, 0, 1, height));
    }
    return { light: light.detach(), dark: dark.detach() };
  }, [theme.material, width, height]);
  const clip = useMemo(
    () => Skia.RRectXY(Skia.XYWHRect(0, 0, width, height), radius, radius),
    [width, height, radius],
  );
  const [a, b, c] = theme.stops;
  return (
    <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
      <Group clip={clip}>
        <Rect x={0} y={0} width={width} height={height}>
          <LinearGradient
            start={base.start}
            end={base.end}
            colors={[a, b, c]}
            positions={[0, 0.52, 1]}
          />
        </Rect>
        {streaks ? (
          <>
            <Path path={streaks.light} color={alpha("#ffffff", theme.sheenAlpha / 2)} />
            <Path path={streaks.dark} color={alpha("#000000", theme.sheenAlpha / 2)} />
          </>
        ) : null}
        {theme.glows.map((g, i) => (
          <Rect key={i} x={0} y={0} width={width} height={height}>
            <RadialGradient
              c={vec((g.x / 100) * width, (g.y / 100) * height)}
              r={far * 0.62}
              colors={[alpha(g.color, g.alpha), alpha(g.color, 0)]}
            />
          </Rect>
        ))}
        <Rect x={0} y={0} width={width} height={height}>
          <LinearGradient
            start={sheen.start}
            end={sheen.end}
            colors={["#ffffff00", alpha("#ffffff", theme.sheenAlpha), "#ffffff00"]}
            positions={[0.28, 0.46, 0.62]}
          />
        </Rect>
        {svg ? (
          <ImageSVG
            svg={svg}
            x={0}
            y={0}
            width={width}
            height={(width * PATTERN_SIZE.height) / PATTERN_SIZE.width}
          />
        ) : null}
      </Group>
    </Canvas>
  );
}

export function CardArt({
  name,
  issuer,
  network,
  color,
  annualFeeCents,
  nickname,
  size = "md",
  style,
  overlay,
}: CardArtProps) {
  const theme = cardTheme({ issuer, color, name, annualFeeCents: annualFeeCents ?? 0 });
  const [width, setWidth] = useState(0);
  const height = width / CARD_ASPECT_RATIO;
  const radius = width * (size === "sm" ? 0.1 : 0.046);
  const small = size === "sm";
  const fs = (k: number) => Math.max(9, width * k);
  const textBase: TextStyle = {
    color: theme.text,
    textShadowColor: theme.text === "#ffffff" ? "rgba(0,0,0,0.35)" : "rgba(255,255,255,0.45)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 1,
  };
  const issuerText = (
    <Text
      numberOfLines={1}
      allowFontScaling={false}
      style={[
        textBase,
        {
          fontSize: fs(0.034),
          fontWeight: theme.upperIssuer ? "600" : "500",
          letterSpacing: theme.upperIssuer ? fs(0.034) * 0.16 : 0,
          textTransform: theme.upperIssuer ? "uppercase" : "none",
        },
      ]}
    >
      {issuer}
    </Text>
  );
  const sameAsIssuer =
    network.toLowerCase().replace(/[^a-z]/g, "") === issuer.toLowerCase().replace(/[^a-z]/g, "");
  const networkText = sameAsIssuer ? null : (
    <Text
      allowFontScaling={false}
      style={[
        textBase,
        {
          fontSize: fs(0.032),
          fontWeight: "700",
          letterSpacing: fs(0.032) * 0.12,
          textTransform: "uppercase",
        },
      ]}
    >
      {network}
    </Text>
  );
  const nameText = (
    <View style={styles.shrink}>
      <Text
        numberOfLines={2}
        allowFontScaling={false}
        style={[
          textBase,
          {
            fontSize: fs(0.058),
            fontWeight: String(theme.nameWeight) as TextStyle["fontWeight"],
            lineHeight: fs(0.058) * 1.15,
          },
        ]}
      >
        {name}
      </Text>
      {nickname ? (
        <Text
          numberOfLines={1}
          allowFontScaling={false}
          style={[textBase, { fontSize: fs(0.034), fontStyle: "italic" }]}
        >
          {nickname}
        </Text>
      ) : null}
    </View>
  );
  const chip = (
    <View
      style={{
        width: width * 0.12,
        height: width * 0.09,
        borderRadius: width * 0.016,
        backgroundColor: theme.chip === "gold" ? "#d4b26a" : "#c7ccd4",
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: "rgba(0,0,0,0.25)",
      }}
    />
  );
  const contactless = (
    <Icon
      name={{ ios: "wave.3.right", android: "contactless" }}
      size={fs(0.05)}
      color={theme.text}
    />
  );
  const row = (
    left: ReactNode,
    right: ReactNode,
    align: "flex-start" | "flex-end" | "center" = "flex-start",
  ) => (
    <View style={[styles.row, { alignItems: align }]}>
      <View style={styles.shrink}>{left}</View>
      {right}
    </View>
  );
  let body: ReactNode = null;
  if (!small && width > 0) {
    switch (theme.layout) {
      case "classic":
        body = (
          <>
            {row(issuerText, contactless)}
            {chip}
            {row(nameText, networkText, "flex-end")}
          </>
        );
        break;
      case "stacked":
        body = (
          <>
            {row(nameText, contactless)}
            {chip}
            {row(issuerText, networkText, "flex-end")}
          </>
        );
        break;
      case "split":
        body = (
          <>
            {row(issuerText, networkText)}
            <View style={[styles.row, styles.start, { gap: width * 0.03 }]}>
              {chip}
              {contactless}
            </View>
            {nameText}
          </>
        );
        break;
      case "minimal":
        body = (
          <>
            {row(chip, contactless, "center")}
            {row(
              nameText,
              <View style={styles.minimalRight}>
                {issuerText}
                {networkText}
              </View>,
              "flex-end",
            )}
          </>
        );
        break;
    }
  }
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`${name} by ${issuer}, ${network}`}
      onLayout={(e) => {
        setWidth(e.nativeEvent.layout.width);
      }}
      style={[
        styles.card,
        small ? null : styles.shadow,
        { aspectRatio: CARD_ASPECT_RATIO, borderRadius: radius, shadowColor: theme.stops[2] },
        style,
      ]}
    >
      {width > 0 ? (
        <CardCanvas theme={theme} width={width} height={height} radius={radius} />
      ) : null}
      {body ? <View style={[styles.body, { padding: width * 0.06 }]}>{body}</View> : null}
      {overlay ? (
        <View style={[styles.overlay, { top: width * 0.04, right: width * 0.04 }]}>{overlay}</View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { width: "100%" },
  shadow: {
    shadowOpacity: 0.35,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 10 },
    elevation: 8,
  },
  body: { ...StyleSheet.absoluteFill, justifyContent: "space-between" },
  row: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  start: { justifyContent: "flex-start", alignItems: "center" },
  shrink: { flexShrink: 1, minWidth: 0 },
  minimalRight: { alignItems: "flex-end", gap: 2, maxWidth: "45%" },
  overlay: { position: "absolute", flexDirection: "row", gap: 8 },
});
