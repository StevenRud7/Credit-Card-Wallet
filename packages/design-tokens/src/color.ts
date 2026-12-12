/** Small color helpers shared by the web and mobile generic card visuals. */

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

const HEX = /^#?([0-9a-f]{6})$/i;

export function parseHex(hex: string): Rgb {
  const match = HEX.exec(hex.trim());
  const digits = match?.[1];
  if (digits === undefined) throw new Error(`Invalid hex color: ${hex}`);
  const n = Number.parseInt(digits, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function toHex({ r, g, b }: Rgb): string {
  const part = (v: number) =>
    Math.round(Math.min(255, Math.max(0, v)))
      .toString(16)
      .padStart(2, "0");
  return `#${part(r)}${part(g)}${part(b)}`;
}

/** Mix `hex` toward `target` by `amount` (0..1). */
export function mix(hex: string, target: string, amount: number): string {
  const a = parseHex(hex);
  const b = parseHex(target);
  return toHex({
    r: a.r + (b.r - a.r) * amount,
    g: a.g + (b.g - a.g) * amount,
    b: a.b + (b.b - a.b) * amount,
  });
}

/** WCAG 2.x relative luminance. */
export function luminance(hex: string): number {
  const { r, g, b } = parseHex(hex);
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG contrast ratio between two colors (1..21). */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const WHITE = "#ffffff";
const INK = "#0f172a";
/** Card text must meet WCAG AA for normal text on every part of the gradient. */
export const CARD_TEXT_MIN_CONTRAST = 4.5;

/** Move `hex` toward `target` in small steps until `ok` holds (bounded). */
function nudge(hex: string, target: string, ok: (c: string) => boolean): string {
  let current = hex;
  for (let i = 0; i < 30 && !ok(current); i++) current = mix(current, target, 0.08);
  return current;
}

/**
 * Gradient + readable text for the generic card visual, from a card's `color` field.
 * Text is white on darker colors and ink on lighter ones; the gradient stop nearest the
 * text color is nudged away until the text meets WCAG AA (4.5:1) on BOTH stops.
 */
export function cardVisualColors(color: string): { from: string; to: string; text: string } {
  const text = contrastRatio(WHITE, color) >= contrastRatio(INK, color) ? WHITE : INK;
  const readable = (c: string) => contrastRatio(text, c) >= CARD_TEXT_MIN_CONTRAST;
  if (text === WHITE) {
    const from = nudge(mix(color, WHITE, 0.08), "#000000", readable);
    const to = nudge(mix(color, "#000000", 0.45), "#000000", readable);
    return { from, to, text };
  }
  const from = nudge(mix(color, WHITE, 0.25), WHITE, readable);
  const to = nudge(mix(color, "#000000", 0.2), WHITE, readable);
  return { from, to, text };
}
