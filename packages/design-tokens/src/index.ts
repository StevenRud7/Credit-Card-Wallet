/**
 * Design tokens shared by web (as CSS variables, see `tokens.css`) and mobile (as values).
 * Colors are hex so React Native can use them directly. Names follow shadcn/ui's
 * variables so web components theme automatically.
 */

export interface ThemeColors {
  background: string;
  foreground: string;
  card: string;
  cardForeground: string;
  popover: string;
  popoverForeground: string;
  primary: string;
  primaryForeground: string;
  secondary: string;
  secondaryForeground: string;
  muted: string;
  mutedForeground: string;
  accent: string;
  accentForeground: string;
  destructive: string;
  border: string;
  input: string;
  ring: string;
  /** Positive state, e.g. "rewards earned". */
  success: string;
  /** Caution state, e.g. "rewards missed". Not an error. */
  warning: string;
}

export interface ChartColors {
  /** Categorical series (cards, categories), in order. */
  series: readonly [string, string, string, string, string];
  earned: string;
  missed: string;
  optimal: string;
}

export interface Theme {
  colors: ThemeColors;
  chart: ChartColors;
}

export const light: Theme = {
  colors: {
    background: "#ffffff",
    foreground: "#0f172a",
    card: "#ffffff",
    cardForeground: "#0f172a",
    popover: "#ffffff",
    popoverForeground: "#0f172a",
    primary: "#1d4ed8",
    primaryForeground: "#ffffff",
    secondary: "#f1f5f9",
    secondaryForeground: "#0f172a",
    muted: "#f1f5f9",
    mutedForeground: "#475569",
    accent: "#eef2ff",
    accentForeground: "#1e1b4b",
    destructive: "#b91c1c",
    border: "#e2e8f0",
    input: "#cbd5e1",
    ring: "#1d4ed8",
    success: "#047857",
    warning: "#b45309",
  },
  chart: {
    series: ["#2563eb", "#0d9488", "#d97706", "#9333ea", "#db2777"],
    earned: "#059669",
    missed: "#d97706",
    optimal: "#2563eb",
  },
};

export const dark: Theme = {
  colors: {
    background: "#0b1120",
    foreground: "#e2e8f0",
    card: "#111827",
    cardForeground: "#e2e8f0",
    popover: "#111827",
    popoverForeground: "#e2e8f0",
    primary: "#60a5fa",
    primaryForeground: "#0b1120",
    secondary: "#1e293b",
    secondaryForeground: "#e2e8f0",
    muted: "#1e293b",
    mutedForeground: "#94a3b8",
    accent: "#1e293b",
    accentForeground: "#e2e8f0",
    destructive: "#f87171",
    border: "#1f2937",
    input: "#334155",
    ring: "#60a5fa",
    success: "#34d399",
    warning: "#fbbf24",
  },
  chart: {
    series: ["#60a5fa", "#2dd4bf", "#fbbf24", "#c084fc", "#f472b6"],
    earned: "#34d399",
    missed: "#fbbf24",
    optimal: "#60a5fa",
  },
};

export const themes = { light, dark } as const;
export type ThemeName = keyof typeof themes;

/** Spacing scale in px (React Native) / rem = px / 16 (web uses Tailwind's own scale). */
export const spacing = {
  0: 0,
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  8: 32,
  10: 40,
  12: 48,
} as const;

export const radius = { sm: 6, md: 8, lg: 10, xl: 14, card: 16 } as const;

export const typography = {
  fontSize: { xs: 12, sm: 14, base: 16, lg: 18, xl: 20, "2xl": 24, "3xl": 30 },
  fontWeight: { regular: "400", medium: "500", semibold: "600", bold: "700" },
  lineHeight: { tight: 1.25, normal: 1.5 },
} as const;

/** Physical card proportions (ISO/IEC 7810 ID-1): width / height. */
export const CARD_ASPECT_RATIO = 85.6 / 53.98;

export * from "./color";
