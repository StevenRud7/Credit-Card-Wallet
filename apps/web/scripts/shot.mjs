#!/usr/bin/env node
// Visual + smoke check for the web app: open routes at desktop and phone sizes, save
// screenshots, and FAIL on console errors, failed API requests (4xx/5xx except 401/404
// probes), or uncaught page errors.
//
// Usage (with the web app and API running):
//   pnpm --filter @rp/web shot [--base http://localhost:3000] [--out shots] [--only desktop|mobile] [--dark] / /wallet ...
// With no routes it checks the main ones (ROUTES below).
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { chromium } from "playwright";

const ROUTES = ["/", "/wallet", "/coverage", "/spending", "/next", "/settings", "/account"];
const VIEWPORTS = {
  desktop: { width: 1280, height: 860 },
  mobile: { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
};

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const value = args[i + 1];
  args.splice(i, 2);
  return value;
};
const base = opt("base", "http://localhost:3000").replace(/\/$/, "");
const out = opt("out", "shots");
const only = opt("only", null);
const dark = args.includes("--dark");
if (dark) args.splice(args.indexOf("--dark"), 1);
const routes = args.length ? args : ROUTES;
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
const problems = [];
for (const [name, viewport] of Object.entries(VIEWPORTS)) {
  if (only && only !== name) continue;
  const { isMobile, hasTouch, deviceScaleFactor, ...size } = viewport;
  const context = await browser.newContext({
    viewport: size,
    isMobile: Boolean(isMobile),
    hasTouch: Boolean(hasTouch),
    deviceScaleFactor: deviceScaleFactor ?? 1,
    colorScheme: dark ? "dark" : "light",
  });
  for (const route of routes) {
    const page = await context.newPage();
    const where = `${name} ${route}`;
    page.on("console", (msg) => {
      if (msg.type() === "error") problems.push(`${where}: console error: ${msg.text()}`);
    });
    page.on("pageerror", (err) => problems.push(`${where}: page error: ${err.message}`));
    page.on("response", (res) => {
      const status = res.status();
      if (status >= 400 && status !== 401 && status !== 404 && res.url().includes("/api/")) {
        problems.push(`${where}: ${status} ${res.request().method()} ${res.url()}`);
      }
    });
    try {
      await page.goto(base + route, { waitUntil: "networkidle", timeout: 45_000 });
      // Let client components settle (queries, charts).
      await page.waitForTimeout(600);
      const file = join(
        out,
        `${name}${dark ? "-dark" : ""}${route === "/" ? "-home" : route.replaceAll("/", "-").replace(/[?&=]/g, "_")}.png`,
      );
      await page.screenshot({ path: file, fullPage: true });
      // Horizontal overflow is a layout bug on phones.
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      );
      if (overflow) problems.push(`${where}: page scrolls sideways`);
      console.log(`ok   ${where} -> ${file}`);
    } catch (err) {
      problems.push(`${where}: ${err instanceof Error ? err.message : String(err)}`);
    }
    await page.close();
  }
  await context.close();
}
await browser.close();

if (problems.length) {
  console.error(`\n${problems.length} problem(s):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log("\nNo problems found.");
