import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { renderTokensCss } from "./css";
import {
  CARD_TEXT_MIN_CONTRAST,
  cardVisualColors,
  contrastRatio,
  dark,
  light,
  mix,
  parseHex,
  themes,
} from "./index";

const AA_TEXT = 4.5;
const AA_GRAPHICS = 3;

describe("design tokens", () => {
  it("tokens.css is up to date (run `pnpm --filter @rp/design-tokens build:css`)", () => {
    const committed = readFileSync(join(import.meta.dirname, "..", "tokens.css"), "utf8");
    expect(committed.replace(/\r\n/g, "\n")).toBe(renderTokensCss());
  });

  for (const [name, theme] of Object.entries(themes)) {
    const c = theme.colors;
    it(`${name}: text pairs meet WCAG AA (4.5:1)`, () => {
      const pairs: [string, string][] = [
        [c.foreground, c.background],
        [c.cardForeground, c.card],
        [c.popoverForeground, c.popover],
        [c.primaryForeground, c.primary],
        [c.secondaryForeground, c.secondary],
        [c.mutedForeground, c.background],
        [c.mutedForeground, c.muted],
        [c.accentForeground, c.accent],
        [c.destructive, c.background],
        [c.success, c.background],
        [c.warning, c.background],
        [c.success, c.card],
        [c.warning, c.card],
        [c.destructive, c.card],
        [c.mutedForeground, c.card],
        [c.primary, c.card],
        [c.primary, c.background],
        [c.mutedForeground, c.secondary],
        [c.primary, c.primarySoft],
        [c.success, c.successSoft],
        [c.warning, c.warningSoft],
        [c.destructive, c.destructiveSoft],
        [c.foreground, c.primarySoft],
      ];
      for (const [fg, bg] of pairs) {
        expect(contrastRatio(fg, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(AA_TEXT);
      }
    });

    it(`${name}: chart colors are visible against the card (3:1)`, () => {
      const chart = [...theme.chart.series, theme.chart.earned, theme.chart.missed];
      for (const color of chart) {
        expect(contrastRatio(color, c.card), color).toBeGreaterThanOrEqual(AA_GRAPHICS);
      }
    });
  }

  it("earned, missed and optimal are three distinct hues", () => {
    for (const theme of Object.values(themes)) {
      const { earned, missed, optimal } = theme.chart;
      expect(new Set([earned, missed, optimal]).size).toBe(3);
    }
  });

  it("light and dark define the same keys", () => {
    expect(Object.keys(dark.colors).sort()).toEqual(Object.keys(light.colors).sort());
  });
});

describe("color helpers", () => {
  it("parses and mixes hex", () => {
    expect(parseHex("#22314f")).toEqual({ r: 0x22, g: 0x31, b: 0x4f });
    expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(() => parseHex("red")).toThrow();
  });

  it("card visual text stays readable on any card color", () => {
    const samples = [
      "#22314f",
      "#b8860b",
      "#e5e4e2",
      "#000000",
      "#ffffff",
      "#c0392b",
      "#808080",
      "#00a3e0",
      "#7a5c00",
      "#ffd700",
    ];
    for (const color of samples) {
      const { from, to, text } = cardVisualColors(color);
      const worst = Math.min(contrastRatio(text, from), contrastRatio(text, to));
      expect(worst, color).toBeGreaterThanOrEqual(CARD_TEXT_MIN_CONTRAST);
    }
  });
});
