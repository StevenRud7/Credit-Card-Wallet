/**
 * Design tokens shared by web (as CSS variables, see `tokens.css`) and mobile (as values).
 * Colors are hex so React Native can use them directly. Names follow shadcn/ui's
 * variables so web components theme automatically.
 *
 * Palette: cool neutrals, one indigo brand accent, and reserved semantic colors
 * (success / warning / destructive). Every text pair meets WCAG AA and the chart colors
 * were checked for color-vision-deficiency separation (see tokens.test.ts).
 * Add fields freely; never rename or remove one (the mobile app reads these values).
 */

export interface ThemeColors {
  /** The app canvas behind cards. Slightly tinted in light mode so white cards lift off it. */
  background: string;
  foreground: string;
  card: string;
  cardForeground: string;
  popover: string;
  popoverForeground: string;
  /** The one brand accent: primary actions, active navigation, links, focus. */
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
  /** Tinted backgrounds for notices, badges and tiles. Text on them uses the base color. */
  primarySoft: string;
  successSoft: string;
  warningSoft: string;
  destructiveSoft: string;
}

export interface ChartColors {
  /** Categorical series (cards, categories), in order. Assign in order; never cycle. */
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
    background: "#f6f7f9",
    foreground: "#0d1220",
    card: "#ffffff",
    cardForeground: "#0d1220",
    popover: "#ffffff",
    popoverForeground: "#0d1220",
    primary: "#4f46e5",
    primaryForeground: "#ffffff",
    secondary: "#eceff3",
    secondaryForeground: "#0d1220",
    muted: "#eceff3",
    mutedForeground: "#525b6e",
    accent: "#eef0ff",
    accentForeground: "#312e81",
    destructive: "#b91c1c",
    border: "#e2e5eb",
    input: "#cfd4dc",
    ring: "#4f46e5",
    success: "#047857",
    warning: "#b45309",
    primarySoft: "#eef0ff",
    successSoft: "#e6f6ef",
    warningSoft: "#fdf3e2",
    destructiveSoft: "#fdeced",
  },
  chart: {
    series: ["#4f46e5", "#c2410c", "#0d9488", "#a16207", "#db2777"],
    earned: "#059669",
    missed: "#c2410c",
    optimal: "#4f46e5",
  },
};

export const dark: Theme = {
  colors: {
    background: "#0b0d12",
    foreground: "#e8eaf0",
    card: "#151821",
    cardForeground: "#e8eaf0",
    popover: "#1a1d28",
    popoverForeground: "#e8eaf0",
    primary: "#8b8ff7",
    primaryForeground: "#0b0d12",
    secondary: "#1f2330",
    secondaryForeground: "#e8eaf0",
    muted: "#1c1f2a",
    mutedForeground: "#9aa1b2",
    accent: "#23274a",
    accentForeground: "#e0e2ff",
    destructive: "#f87171",
    border: "#262a36",
    input: "#343949",
    ring: "#8b8ff7",
    success: "#34d399",
    warning: "#fbbf24",
    primarySoft: "#1e2142",
    successSoft: "#0e2a22",
    warningSoft: "#2d2412",
    destructiveSoft: "#33191c",
  },
  chart: {
    series: ["#7c7ff2", "#e2692a", "#0ea592", "#c28c10", "#dc5596"],
    earned: "#10a37f",
    missed: "#e2692a",
    optimal: "#7c7ff2",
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
  16: 64,
} as const;

/** Corner radii in px. `card` is the generic card visual; `full` is a pill. */
export const radius = { sm: 6, md: 8, lg: 10, xl: 14, card: 16, "2xl": 20, full: 9999 } as const;

/** Elevation. CSS box-shadow strings (web); mobile can read `elevation` for Android. */
export const shadow = {
  xs: { css: "0 1px 2px 0 rgb(13 18 32 / 0.05)", elevation: 1 },
  sm: {
    css: "0 1px 3px 0 rgb(13 18 32 / 0.07), 0 1px 2px -1px rgb(13 18 32 / 0.06)",
    elevation: 2,
  },
  md: {
    css: "0 6px 16px -4px rgb(13 18 32 / 0.10), 0 2px 4px -2px rgb(13 18 32 / 0.06)",
    elevation: 4,
  },
  lg: {
    css: "0 16px 40px -12px rgb(13 18 32 / 0.18), 0 4px 10px -4px rgb(13 18 32 / 0.08)",
    elevation: 8,
  },
} as const;

export const typography = {
  fontSize: { xs: 12, sm: 14, base: 16, lg: 18, xl: 20, "2xl": 24, "3xl": 30, "4xl": 36 },
  fontWeight: { regular: "400", medium: "500", semibold: "600", bold: "700" },
  lineHeight: { tight: 1.25, normal: 1.5, snug: 1.35, relaxed: 1.65 },
  /** Letter spacing in em: tighten large headings, open up small caps labels. */
  letterSpacing: { tight: -0.02, normal: 0, wide: 0.04 },
} as const;

/** App-shell measurements in px. */
export const layout = {
  /** Max width of the page content column. */
  contentMaxWidth: 1152,
  headerHeight: 64,
  /** Mobile bottom tab bar height, before the safe-area inset. */
  tabBarHeight: 64,
  /** Minimum touch target (WCAG 2.5.5 / platform guidelines). */
  touchTarget: 44,
} as const;

/** Physical card proportions (ISO/IEC 7810 ID-1): width / height. */
export const CARD_ASPECT_RATIO = 85.6 / 53.98;

export * from "./color";
