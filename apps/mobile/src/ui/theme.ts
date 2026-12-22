/**
 * The mobile theme. On iOS the surfaces and text use the system's semantic colors
 * (PlatformColor), so the app follows Dark Mode, Increase Contrast and the iOS 26 look
 * exactly like built-in apps. The brand accent and data colors come from @rp/design-tokens,
 * shared with the web. On Android the token colors are used throughout.
 */
import { themes, type ChartColors } from "@rp/design-tokens";
import { Platform, PlatformColor, useColorScheme, type ColorValue } from "react-native";

export interface Palette {
  /** Screen background behind grouped content. */
  background: ColorValue;
  /** Grouped content (list sections, tiles). */
  surface: ColorValue;
  /** A surface on a surface (inputs inside a tile). */
  surfaceRaised: ColorValue;
  /** Quiet fills: chips, tinted button backgrounds, meter tracks. */
  fill: ColorValue;
  label: ColorValue;
  secondaryLabel: ColorValue;
  tertiaryLabel: ColorValue;
  separator: ColorValue;
  /** The brand accent: primary actions, links, selection. */
  tint: string;
  /** Text and icons on the tint. */
  onTint: string;
  /** The tint at low strength, for tinted (secondary) buttons and badges. */
  tintSoft: string;
  success: ColorValue;
  warning: ColorValue;
  destructive: ColorValue;
  successSoft: string;
  warningSoft: string;
  destructiveSoft: string;
}

export interface MobileTheme {
  dark: boolean;
  colors: Palette;
  chart: ChartColors;
  /** Plain hex colors for Skia and charts (they can't take PlatformColor). */
  hex: { background: string; surface: string; label: string; secondaryLabel: string };
}

const ios = (name: string, fallback: string): ColorValue =>
  Platform.OS === "ios" ? PlatformColor(name) : fallback;

function build(dark: boolean): MobileTheme {
  const t = dark ? themes.dark : themes.light;
  const c = t.colors;
  return {
    dark,
    colors: {
      background: ios("systemGroupedBackground", c.background),
      surface: ios("secondarySystemGroupedBackground", c.card),
      surfaceRaised: ios("tertiarySystemGroupedBackground", c.secondary),
      fill: ios("tertiarySystemFill", c.muted),
      label: ios("label", c.foreground),
      secondaryLabel: ios("secondaryLabel", c.mutedForeground),
      tertiaryLabel: ios("tertiaryLabel", c.mutedForeground),
      separator: ios("separator", c.border),
      tint: c.primary,
      onTint: c.primaryForeground,
      tintSoft: c.primarySoft,
      success: ios("systemGreen", c.success),
      warning: ios("systemOrange", c.warning),
      destructive: ios("systemRed", c.destructive),
      successSoft: c.successSoft,
      warningSoft: c.warningSoft,
      destructiveSoft: c.destructiveSoft,
    },
    chart: t.chart,
    hex: {
      background: dark ? "#000000" : "#f2f2f7",
      surface: dark ? "#1c1c1e" : "#ffffff",
      label: c.foreground,
      secondaryLabel: c.mutedForeground,
    },
  };
}

const LIGHT = build(false);
const DARK = build(true);

export function useTheme(): MobileTheme {
  return useColorScheme() === "dark" ? DARK : LIGHT;
}

/** iOS 26 rounds grouped sections more; concentric inner shapes subtract the padding. */
export const RADIUS = {
  section: Platform.OS === "ios" ? 26 : 16,
  tile: Platform.OS === "ios" ? 22 : 14,
  control: 12,
  capsule: 999,
} as const;

/** 4-pt grid used by every screen. */
export const SPACE = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 28, section: 32 } as const;

/** Minimum touch target (Apple HIG and WCAG 2.5.5). */
export const HIT = 44;
