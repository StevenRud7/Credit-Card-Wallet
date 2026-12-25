/**
 * Generic card looks (ground rule 4): each issuer gets its OWN abstract style (pattern,
 * layout, typography), never a replica of real card art, logos or trademark shapes. The
 * card's catalog `color` stays the base, so cards from one issuer still differ, and a
 * per-card seed (from the name) moves the glows and pattern a little.
 *
 * Materials: matte plastic (no annual fee), satin (a fee), metal (a fee of
 * PREMIUM_FEE_CENTS or more, or `tier: "premium"`). Metal is dark and tinted by the color,
 * or brushed silver when the color is nearly gray. A very light, nearly neutral color is a
 * titanium card (brushed silver) whatever the fee, so a $0 titanium card doesn't read as
 * blue-gray plastic.
 *
 * Every theme's text meets WCAG AA (4.5:1) on every surface it can sit on: the gradient
 * stops, the glows blended over them, and the pattern and sheen overlays at full
 * strength. `minTextContrast` measures it; `cardTheme` nudges colors until it holds.
 */

import { CARD_TEXT_MIN_CONTRAST, contrastRatio, mix, parseHex, toHex } from "@rp/design-tokens";

export type IssuerKey =
  | "chase"
  | "amex"
  | "capital-one"
  | "citi"
  | "wells-fargo"
  | "bank-of-america"
  | "us-bank"
  | "column"
  | "other";

export type Material = "matte" | "satin" | "metal";
export type Pattern =
  "pinstripe" | "arcs" | "waves" | "halftone" | "bands" | "contours" | "grid" | "facets" | "grain";
/**
 * Where the text sits:
 * - classic: issuer top left, name bottom left, network bottom right
 * - stacked: name top left, issuer and network along the bottom
 * - split: issuer top left, network top right, name bottom left
 * - minimal: name bottom left, issuer and network stacked bottom right
 */
export type Layout = "classic" | "stacked" | "split" | "minimal";
export type Tone = "deep" | "bright" | "pastel";
export type CardTier = "standard" | "premium";
export type CardSize = "sm" | "md" | "lg";

/** An annual fee at or above this makes a metal card. */
export const PREMIUM_FEE_CENTS = 25_000;

export const ISSUER_KEYS: readonly IssuerKey[] = [
  "chase",
  "amex",
  "capital-one",
  "citi",
  "wells-fargo",
  "bank-of-america",
  "us-bank",
  "column",
  "other",
];

interface IssuerStyle {
  pattern: Pattern;
  layout: Layout;
  /** Base gradient angle, degrees. */
  angle: number;
  /** Hue shift of the mesh glows, degrees (adds color depth around the base). */
  hueShift: number;
  /** Issuer text in capitals with wide tracking (else normal case). */
  upperIssuer: boolean;
  nameWeight: 500 | 600 | 700;
  /** Plastic cards: deep (rich, dark), bright (saturated mid-tone) or pastel (light, ink text). */
  tone: Tone;
}

const STYLES: Record<IssuerKey, IssuerStyle> = {
  chase: {
    pattern: "pinstripe",
    layout: "classic",
    angle: 135,
    hueShift: 18,
    upperIssuer: true,
    nameWeight: 600,
    tone: "bright",
  },
  amex: {
    pattern: "arcs",
    layout: "stacked",
    angle: 160,
    hueShift: -22,
    upperIssuer: true,
    nameWeight: 500,
    tone: "pastel",
  },
  "capital-one": {
    pattern: "waves",
    layout: "split",
    angle: 120,
    hueShift: 30,
    upperIssuer: false,
    nameWeight: 700,
    tone: "deep",
  },
  citi: {
    pattern: "halftone",
    layout: "minimal",
    angle: 200,
    hueShift: -30,
    upperIssuer: false,
    nameWeight: 600,
    tone: "pastel",
  },
  "wells-fargo": {
    pattern: "bands",
    layout: "classic",
    angle: 110,
    hueShift: 24,
    upperIssuer: false,
    nameWeight: 700,
    tone: "bright",
  },
  "bank-of-america": {
    pattern: "contours",
    layout: "split",
    angle: 145,
    hueShift: -18,
    upperIssuer: true,
    nameWeight: 600,
    tone: "deep",
  },
  "us-bank": {
    pattern: "grid",
    layout: "stacked",
    angle: 125,
    hueShift: 36,
    upperIssuer: false,
    nameWeight: 600,
    tone: "bright",
  },
  column: {
    pattern: "facets",
    layout: "minimal",
    angle: 150,
    hueShift: 0,
    upperIssuer: true,
    nameWeight: 500,
    tone: "deep",
  },
  other: {
    pattern: "grain",
    layout: "classic",
    angle: 135,
    hueShift: 20,
    upperIssuer: false,
    nameWeight: 600,
    tone: "bright",
  },
};

/** The issuer's style key from its display name (Discover cards are Capital One now). */
export function issuerKey(issuer: string): IssuerKey {
  const s = issuer.toLowerCase().replace(/[^a-z]/g, "");
  if (s.includes("chase")) return "chase";
  if (s.includes("americanexpress") || s === "amex") return "amex";
  if (s.includes("capitalone") || s.includes("discover")) return "capital-one";
  if (s === "citi" || s.startsWith("citibank")) return "citi";
  if (s.includes("wellsfargo")) return "wells-fargo";
  if (s.includes("bankofamerica")) return "bank-of-america";
  if (s.includes("usbank")) return "us-bank";
  if (s.includes("column") || s.includes("bilt")) return "column";
  return "other";
}

// ---- color helpers ----

interface Hsl {
  h: number; // 0..360
  s: number; // 0..1
  l: number; // 0..1
}

function toHsl(hex: string): Hsl {
  const { r, g, b } = parseHex(hex);
  const [rn, gn, bn] = [r / 255, g / 255, b / 255];
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === rn) h = ((gn - bn) / d) % 6;
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return { h: (h * 60 + 360) % 360, s, l };
}

function fromHsl({ h, s, l }: Hsl): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] =
    h < 60
      ? [c, x, 0]
      : h < 120
        ? [x, c, 0]
        : h < 180
          ? [0, c, x]
          : h < 240
            ? [0, x, c]
            : h < 300
              ? [x, 0, c]
              : [c, 0, x];
  return toHex({ r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 });
}

function adjust(hex: string, change: Partial<Hsl> & { dh?: number; ds?: number }): string {
  const hsl = toHsl(hex);
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  return fromHsl({
    h: ((((change.h ?? hsl.h) + (change.dh ?? 0)) % 360) + 360) % 360,
    s: clamp((change.s ?? hsl.s) + (change.ds ?? 0)),
    l: clamp(change.l ?? hsl.l),
  });
}

function rgba(hex: string, alpha: number): string {
  const { r, g, b } = parseHex(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** A small stable hash of a string (FNV-1a), for per-card variation. */
export function seedOf(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const WHITE = "#ffffff";
const BLACK = "#000000";
const INK = "#0f172a";

// ---- themes ----

export interface CardTheme {
  issuer: IssuerKey;
  material: Material;
  pattern: Pattern;
  layout: Layout;
  upperIssuer: boolean;
  nameWeight: 500 | 600 | 700;
  /** All text on the card (no translucent text: contrast holds everywhere). */
  text: string;
  /** Base gradient, light to dark (or the reverse for metal), and its angle. */
  stops: readonly [string, string, string];
  angle: number;
  /** Mesh glows over the base: color, strength (0..1) and position (percent). */
  glows: readonly { color: string; alpha: number; x: number; y: number }[];
  /** Strongest opacity of the pattern (drawn in the text color). */
  patternAlpha: number;
  /** Strongest opacity of the white sheen (and of brushed-metal streaks). */
  sheenAlpha: number;
  chip: "gold" | "silver";
  seed: number;
}

export interface ThemeInput {
  issuer: string;
  color: string;
  name?: string | undefined;
  annualFeeCents?: number | undefined;
  tier?: CardTier | undefined;
}

/** A very light, nearly neutral color: a titanium (brushed silver) card. */
export function isTitanium(color: string): boolean {
  const { s, l } = toHsl(color);
  return l >= 0.8 && s < 0.12;
}

export function materialFor(annualFeeCents?: number, tier?: CardTier): Material {
  if (tier === "premium" || (annualFeeCents ?? 0) >= PREMIUM_FEE_CENTS) return "metal";
  if ((annualFeeCents ?? 0) > 0) return "satin";
  return "matte";
}

/** Every surface the text can sit on (sampled), for contrast checks. */
function surfaces(
  theme: Pick<CardTheme, "stops" | "glows" | "patternAlpha" | "sheenAlpha" | "text">,
) {
  const [a, b, c] = theme.stops;
  const base = [a, b, c, mix(a, b, 0.5), mix(b, c, 0.5)];
  const glowed = base.flatMap((s) => [
    s,
    ...theme.glows.flatMap((g) => [mix(s, g.color, g.alpha / 2), mix(s, g.color, g.alpha)]),
  ]);
  // The sheen and brushed-metal streaks can stack: allow 1.5x the sheen either way.
  const sheen = theme.sheenAlpha * 1.5;
  return glowed.flatMap((s) => {
    const patterned = mix(s, theme.text, theme.patternAlpha);
    return [
      s,
      patterned,
      mix(s, WHITE, sheen),
      mix(patterned, WHITE, sheen),
      mix(s, BLACK, sheen),
      mix(patterned, BLACK, sheen),
    ];
  });
}

/** The lowest contrast of the theme's text on any surface it can sit on. */
export function minTextContrast(
  theme: Pick<CardTheme, "stops" | "glows" | "patternAlpha" | "sheenAlpha" | "text">,
): number {
  return Math.min(...surfaces(theme).map((s) => contrastRatio(theme.text, s)));
}

/** Move every color away from the text color until the text is readable everywhere. */
function readable(theme: CardTheme): CardTheme {
  const away = theme.text === WHITE ? BLACK : WHITE;
  let current = theme;
  for (let i = 0; i < 40 && minTextContrast(current) < CARD_TEXT_MIN_CONTRAST; i++) {
    current = {
      ...current,
      stops: current.stops.map((s) => mix(s, away, 0.06)) as unknown as CardTheme["stops"],
      glows: current.glows.map((g) => ({ ...g, color: mix(g.color, away, 0.06) })),
    };
  }
  return current;
}

const cache = new Map<string, CardTheme>();

/** The generic look for a card (see the module docstring). Memoized: themes are pure. */
export function cardTheme(input: ThemeInput): CardTheme {
  const id = [input.issuer, input.color, input.name, input.annualFeeCents, input.tier].join("|");
  let theme = cache.get(id);
  if (theme === undefined) {
    theme = buildTheme(input);
    if (cache.size > 500) cache.clear();
    cache.set(id, theme);
  }
  return theme;
}

function buildTheme({ issuer, color, name, annualFeeCents, tier }: ThemeInput): CardTheme {
  const key = issuerKey(issuer);
  const style = STYLES[key];
  const material = isTitanium(color) ? "metal" : materialFor(annualFeeCents, tier);
  const seed = seedOf(`${issuer}|${name ?? ""}`);
  const flip = seed % 2 === 0 ? 1 : -1;
  const hsl = toHsl(color);
  // Catalog colors are muted; give them a little more life.
  const vivid = adjust(color, { s: Math.min(0.78, hsl.s + 0.14) });
  const glowX = 15 + (seed % 50);
  const glowY = 10 + ((seed >> 6) % 40);

  let stops: [string, string, string];
  let glows: CardTheme["glows"];
  let text: string;
  let chip: CardTheme["chip"] = "gold";
  let patternAlpha = material === "matte" ? 0.2 : 0.16;
  let sheenAlpha = material === "satin" ? 0.16 : 0.1;

  if (material === "metal" && hsl.s < 0.16) {
    // Brushed silver, faintly tinted.
    text = INK;
    chip = "silver";
    stops = [mix(color, "#f3f4f6", 0.86), mix(color, "#c9ced6", 0.8), mix(color, "#e7e9ee", 0.84)];
    glows = [{ color: mix(vivid, WHITE, 0.6), alpha: 0.5, x: glowX, y: glowY }];
    patternAlpha = 0.14;
    sheenAlpha = 0.14;
  } else if (material === "metal") {
    // Dark metal tinted by the card's color, with a colored bloom.
    text = WHITE;
    stops = [mix(vivid, "#30343b", 0.5), mix(vivid, "#0b0d10", 0.74), mix(vivid, "#1c2026", 0.62)];
    glows = [
      { color: adjust(vivid, { dh: style.hueShift * flip }), alpha: 0.45, x: glowX, y: glowY },
    ];
    patternAlpha = 0.14;
    sheenAlpha = 0.12;
  } else {
    const hue = (dl: number, ds = 0, dh = 0) =>
      adjust(vivid, { l: Math.min(0.95, Math.max(0.05, dl)), ds, dh: dh * flip });
    if (style.tone === "pastel") {
      const base = hue(0.86, 0.12);
      stops = [hue(0.93, 0.1), base, hue(0.77, 0.12)];
      glows = [
        { color: hue(0.74, 0.25, style.hueShift), alpha: 0.65, x: glowX, y: glowY },
        { color: hue(0.95, 0, -style.hueShift), alpha: 0.7, x: 100 - glowX, y: 100 - glowY },
      ];
    } else {
      const l = style.tone === "bright" ? 0.42 : Math.min(0.3, Math.max(0.2, hsl.l));
      const ds = style.tone === "bright" ? 0.3 : 0.12;
      stops = [hue(l + 0.08, ds), hue(l, ds), hue(l - 0.14, ds)];
      glows = [
        { color: hue(l + 0.16, ds + 0.1, style.hueShift), alpha: 0.7, x: glowX, y: glowY },
        {
          color: hue(l - 0.08, ds, -style.hueShift),
          alpha: 0.6,
          x: 100 - glowX,
          y: 100 - glowY,
        },
      ];
    }
    text = contrastRatio(WHITE, stops[1]) >= contrastRatio(INK, stops[1]) ? WHITE : INK;
    if (material === "satin") chip = "silver";
  }

  return readable({
    issuer: key,
    material,
    pattern: style.pattern,
    layout: style.layout,
    upperIssuer: style.upperIssuer,
    nameWeight: style.nameWeight,
    text,
    stops,
    angle: style.angle + (seed % 21) - 10,
    glows,
    patternAlpha,
    sheenAlpha,
    chip,
    seed,
  });
}

// ---- CSS ----

/** The card's CSS background: sheen, glows, (brushed streaks,) base gradient. */
/**
 * The card's CSS background layers. `metalStreaks: false` leaves out the brushed-metal
 * repeating gradient, for renderers without repeating gradients (React Native draws the
 * streaks separately).
 */
export function themeBackground(
  theme: CardTheme,
  { metalStreaks = true }: { metalStreaks?: boolean } = {},
): string {
  const layers: string[] = [
    `linear-gradient(115deg, transparent 28%, ${rgba(WHITE, theme.sheenAlpha)} 46%, transparent 62%)`,
    ...theme.glows.map(
      (g) =>
        `radial-gradient(ellipse at ${g.x}% ${g.y}%, ${rgba(g.color, g.alpha)} 0%, transparent 62%)`,
    ),
  ];
  if (theme.material === "metal" && metalStreaks) {
    const a = (theme.sheenAlpha / 2).toFixed(3);
    layers.push(
      `repeating-linear-gradient(90deg, rgba(255,255,255,${a}) 0 1px, transparent 1px 3px, rgba(0,0,0,${a}) 3px 4px, transparent 4px 6px)`,
    );
  }
  const [a, b, c] = theme.stops;
  layers.push(`linear-gradient(${theme.angle}deg, ${a} 0%, ${b} 52%, ${c} 100%)`);
  return layers.join(", ");
}

const W = 400;
const H = 252;

/** The card pattern's viewBox (a card's proportions), for native renderers. */
export const PATTERN_SIZE = { width: W, height: H } as const;

function svgUrl(body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice">${body}</svg>`;
}

function fade(id: string, color: string, alpha: number, x2 = 1, y2 = 1): string {
  return `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="${color}" stop-opacity="${alpha}"/><stop offset="1" stop-color="${color}" stop-opacity="${(alpha * 0.15).toFixed(3)}"/></linearGradient>`;
}

/** The pattern as a CSS background image (an inline SVG; decorative, no text). */
export function patternImage(theme: CardTheme): string {
  return `url("data:image/svg+xml,${encodeURIComponent(patternSvg(theme))}")`;
}

/** The pattern as a standalone SVG document (mobile draws it with Skia). */
export function patternSvg(theme: CardTheme): string {
  const c = theme.text;
  const a = theme.patternAlpha;
  const s = theme.seed;
  const r2 = (v: number) => Math.round(v * 100) / 100;
  switch (theme.pattern) {
    case "pinstripe": {
      const lines: string[] = [];
      for (let x = -H; x < W; x += 7) lines.push(`M${x} ${H}L${x + H} 0`);
      return svgUrl(
        `<defs>${fade("f", c, a, 1, 0)}</defs><path d="${lines.join("")}" stroke="url(#f)" stroke-width="0.7" fill="none"/>`,
      );
    }
    case "arcs": {
      const cx = W - 30 - (s % 80);
      const cy = H + 40;
      const rings: string[] = [];
      for (let r = 30; r < 520; r += 11) rings.push(`<circle cx="${cx}" cy="${cy}" r="${r}"/>`);
      return svgUrl(
        `<defs>${fade("f", c, a, 0, 1)}</defs><g fill="none" stroke="url(#f)" stroke-width="0.8">${rings.join("")}</g>`,
      );
    }
    case "waves": {
      const paths: string[] = [];
      const lift = 30 + (s % 30);
      for (let i = 0; i < 16; i++) {
        const y = 70 + i * 12;
        paths.push(`M-20 ${y}C90 ${y - lift} 210 ${y + lift} 420 ${y - lift / 2}`);
      }
      return svgUrl(
        `<defs>${fade("f", c, a, 1, 0.3)}</defs><path d="${paths.join("")}" fill="none" stroke="url(#f)" stroke-width="1"/>`,
      );
    }
    case "halftone":
      return svgUrl(
        `<defs><pattern id="p" width="9" height="9" patternUnits="userSpaceOnUse"><circle cx="4.5" cy="4.5" r="1.6" fill="${c}"/></pattern><linearGradient id="g" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="${a}"/><stop offset="0.6" stop-color="#fff" stop-opacity="0"/></linearGradient><mask id="m"><rect width="${W}" height="${H}" fill="url(#g)"/></mask></defs><rect width="${W}" height="${H}" fill="url(#p)" mask="url(#m)"/>`,
      );
    case "bands": {
      const o = s % 60;
      return svgUrl(
        `<g fill="${c}"><path d="M${120 + o} 0H${200 + o}L${60 + o} ${H}H${-20 + o}Z" fill-opacity="${r2(a * 0.6)}"/><path d="M${230 + o} 0H${265 + o}L${125 + o} ${H}H${90 + o}Z" fill-opacity="${r2(a * 0.9)}"/><path d="M${300 + o} 0H420V${H}H${160 + o}Z" fill-opacity="${r2(a * 0.35)}"/></g>`,
      );
    }
    case "contours": {
      const cx = 260 + (s % 90);
      const cy = 60 + ((s >> 4) % 80);
      const rings: string[] = [];
      for (let i = 1; i < 22; i++) {
        const rx = i * 17 + ((i * 7 + s) % 9);
        const ry = i * 11 + ((i * 5 + s) % 7);
        rings.push(
          `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" transform="rotate(${-18 + (s % 12)} ${cx} ${cy})"/>`,
        );
      }
      return svgUrl(
        `<defs>${fade("f", c, a, 0, 1)}</defs><g fill="none" stroke="url(#f)" stroke-width="0.8">${rings.join("")}</g>`,
      );
    }
    case "grid":
      return svgUrl(
        `<defs><pattern id="p" width="14" height="14" patternUnits="userSpaceOnUse"><path d="M14 0H0V14" fill="none" stroke="${c}" stroke-width="0.6"/></pattern><radialGradient id="g" cx="0.85" cy="0.1" r="0.9"><stop offset="0" stop-color="#fff" stop-opacity="${a}"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient><mask id="m"><rect width="${W}" height="${H}" fill="url(#g)"/></mask></defs><rect width="${W}" height="${H}" fill="url(#p)" mask="url(#m)"/>`,
      );
    case "facets": {
      const o = s % 40;
      const polys = [
        [`0,0 ${150 + o},0 60,${110 + o}`, 0.5],
        [`${150 + o},0 ${290 - o},0 200,${120 + o}`, 0.25],
        [`${290 - o},0 ${W},0 ${W},${100 + o} 200,${120 + o}`, 0.8],
        [`60,${110 + o} 200,${120 + o} 140,${H}`, 0.35],
        [`200,${120 + o} ${W},${100 + o} ${W},${H} 140,${H}`, 0.6],
        [`0,0 60,${110 + o} 140,${H} 0,${H}`, 0.15],
      ] as const;
      return svgUrl(
        `<g fill="${c}">${polys.map(([p, f]) => `<polygon points="${p}" fill-opacity="${r2(a * f)}"/>`).join("")}</g>`,
      );
    }
    case "grain":
      return svgUrl(
        `<filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="${s % 97}" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 ${c === WHITE ? 1 : 0} 0 0 0 0 ${c === WHITE ? 1 : 0} 0 0 0 0 ${c === WHITE ? 1 : 0} 0 0 0 ${r2(a * 1.4)} -${r2(a * 0.4)}"/></filter><rect width="${W}" height="${H}" filter="url(#n)"/>`,
      );
  }
}
