import { CARD_TEXT_MIN_CONTRAST, contrastRatio } from "@rp/design-tokens";
import { describe, expect, it } from "vitest";

import {
  cardTheme,
  isTitanium,
  ISSUER_KEYS,
  issuerKey,
  materialFor,
  minTextContrast,
  patternImage,
  PREMIUM_FEE_CENTS,
  themeBackground,
  type IssuerKey,
} from "./card-themes";

const ISSUER_NAMES: Record<IssuerKey, string> = {
  chase: "Chase",
  amex: "American Express",
  "capital-one": "Capital One",
  citi: "Citi",
  "wells-fargo": "Wells Fargo",
  "bank-of-america": "Bank of America",
  "us-bank": "U.S. Bank",
  column: "Column",
  other: "Some Credit Union",
};

// Every catalog color, plus extremes (white, black, bright, light gray, gold).
const COLORS = [
  "#0f5257",
  "#7a2e2e",
  "#264653",
  "#1b3b5f",
  "#2f4858",
  "#3d4451",
  "#4a3f6b",
  "#5c3d2e",
  "#1f4e79",
  "#3b5249",
  "#2e5e4e",
  "#5b2a86",
  "#22314f",
  "#ffffff",
  "#000000",
  "#00a3e0",
  "#e5e4e2",
  "#b8860b",
  "#ffd700",
  "#ff0000",
];
const FEES = [0, 9500, PREMIUM_FEE_CENTS, 89500];

describe("issuerKey", () => {
  it.each([
    ["Chase", "chase"],
    ["JPMorgan Chase", "chase"],
    ["American Express", "amex"],
    ["Amex", "amex"],
    ["Capital One", "capital-one"],
    ["Discover", "capital-one"],
    ["Citi", "citi"],
    ["Citizens", "other"],
    ["Wells Fargo", "wells-fargo"],
    ["Bank of America", "bank-of-america"],
    ["U.S. Bank", "us-bank"],
    ["Column", "column"],
    ["Column N.A. (Bilt)", "column"],
    ["Barclays", "other"],
  ])("%s -> %s", (name, key) => {
    expect(issuerKey(name)).toBe(key);
  });
});

describe("materialFor", () => {
  it("picks matte, satin or metal by fee, or metal for the premium tier", () => {
    expect(materialFor(0)).toBe("matte");
    expect(materialFor(undefined)).toBe("matte");
    expect(materialFor(9500)).toBe("satin");
    expect(materialFor(PREMIUM_FEE_CENTS - 1)).toBe("satin");
    expect(materialFor(PREMIUM_FEE_CENTS)).toBe("metal");
    expect(materialFor(0, "premium")).toBe("metal");
  });
});

describe("contrast helper", () => {
  it("reports the worst surface, including overlays", () => {
    const plain = {
      text: "#ffffff",
      stops: ["#000000", "#000000", "#000000"] as const,
      glows: [],
      patternAlpha: 0,
      sheenAlpha: 0,
    };
    expect(minTextContrast(plain)).toBeCloseTo(21, 5);
    // A white sheen over black lowers the contrast of white text.
    expect(minTextContrast({ ...plain, sheenAlpha: 0.5 })).toBeLessThan(21);
    // A light glow is a surface too.
    const glowed = { ...plain, glows: [{ color: "#ffffff", alpha: 1, x: 0, y: 0 }] };
    expect(minTextContrast(glowed)).toBeCloseTo(1, 5);
  });
});

describe("cardTheme", () => {
  it("passes WCAG AA text contrast on every issuer, color and fee", () => {
    for (const key of ISSUER_KEYS) {
      for (const color of COLORS) {
        for (const fee of FEES) {
          const theme = cardTheme({
            issuer: ISSUER_NAMES[key],
            color,
            name: "Test",
            annualFeeCents: fee,
          });
          expect(theme.issuer).toBe(key);
          const worst = minTextContrast(theme);
          expect(worst, `${key} ${color} ${fee}`).toBeGreaterThanOrEqual(CARD_TEXT_MIN_CONTRAST);
          // The base stops alone pass too (no overlay rounding luck).
          for (const stop of theme.stops) {
            expect(contrastRatio(theme.text, stop)).toBeGreaterThanOrEqual(CARD_TEXT_MIN_CONTRAST);
          }
        }
      }
    }
  }, 60_000); // 720 themes: slow on a busy machine

  it("gives each issuer its own pattern", () => {
    const patterns = ISSUER_KEYS.map(
      (k) => cardTheme({ issuer: ISSUER_NAMES[k], color: "#1f4e79" }).pattern,
    );
    expect(new Set(patterns).size).toBe(ISSUER_KEYS.length);
  });

  it("varies cards of one issuer and color by name", () => {
    const a = cardTheme({ issuer: "Chase", color: "#1f4e79", name: "Freedom Flex" });
    const b = cardTheme({ issuer: "Chase", color: "#1f4e79", name: "Freedom Rise" });
    expect(themeBackground(a)).not.toBe(themeBackground(b));
  });

  it("is deterministic", () => {
    const input = { issuer: "Citi", color: "#4a3f6b", name: "Double Cash", annualFeeCents: 0 };
    expect(cardTheme(input)).toEqual(cardTheme(input));
  });

  it("makes premium cards metal: dark and tinted, or silver for a gray color", () => {
    const dark = cardTheme({ issuer: "Chase", color: "#2e5e4e", annualFeeCents: 79500 });
    expect(dark.material).toBe("metal");
    expect(dark.text).toBe("#ffffff");
    expect(themeBackground(dark)).toContain("repeating-linear-gradient");
    // Native renderers draw the streaks themselves: only plain linear/radial layers.
    const native = themeBackground(dark, { metalStreaks: false });
    expect(native).not.toContain("repeating");
    expect(native).toMatch(/^linear-gradient\(115deg/);
    expect(native).toMatch(/linear-gradient\(\d+deg, #[0-9a-f]{6} 0%/i);
    const silver = cardTheme({ issuer: "American Express", color: "#3d4451", tier: "premium" });
    expect(silver.material).toBe("metal");
    expect(silver.chip).toBe("silver");
    expect(silver.text).not.toBe("#ffffff");
  });

  it("gives a very light gray card the titanium (brushed silver) look, even with no fee", () => {
    expect(isTitanium("#d4d6db")).toBe(true);
    // Light but tinted (Discover it Chrome) and mid grays (Quicksilver) stay plastic.
    expect(isTitanium("#cfd5db")).toBe(false);
    expect(isTitanium("#9aa3ad")).toBe(false);
    const titanium = cardTheme({ issuer: "Goldman Sachs", color: "#d4d6db", annualFeeCents: 0 });
    expect(titanium.material).toBe("metal");
    expect(titanium.chip).toBe("silver");
    expect(titanium.text).toBe("#0f172a");
    expect(themeBackground(titanium)).toContain("repeating-linear-gradient");
    expect(minTextContrast(titanium)).toBeGreaterThanOrEqual(CARD_TEXT_MIN_CONTRAST);
    const plastic = cardTheme({ issuer: "Discover", color: "#cfd5db", annualFeeCents: 0 });
    expect(plastic.material).toBe("matte");
  });
});

describe("patternImage", () => {
  it("is an inline SVG with no text or digits beyond geometry", () => {
    for (const key of ISSUER_KEYS) {
      const url = patternImage(cardTheme({ issuer: ISSUER_NAMES[key], color: "#264653" }));
      expect(url.startsWith('url("data:image/svg+xml,')).toBe(true);
      const svg = decodeURIComponent(url.slice(24, -2));
      expect(svg).not.toMatch(/<text|<image|href=/);
    }
  });
});

describe("patternSvg", () => {
  it("is the same drawing patternImage embeds", async () => {
    const { patternSvg } = await import("./card-themes");
    const theme = cardTheme({ issuer: "Chase", color: "#264653", name: "Freedom" });
    const svg = patternSvg(theme);
    expect(svg.startsWith("<svg")).toBe(true);
    expect(patternImage(theme)).toBe(`url("data:image/svg+xml,${encodeURIComponent(svg)}")`);
  });
});
