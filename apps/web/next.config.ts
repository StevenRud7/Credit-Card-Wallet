import path from "node:path";

import { loadEnvConfig } from "@next/env";
import type { NextConfig } from "next";

// Load the monorepo's root .env (NEXT_PUBLIC_API_URL etc.); Next.js only reads apps/web/.env*.
const repoRoot = path.resolve(import.meta.dirname, "..", "..");
loadEnvConfig(repoRoot);

const isDev = process.env.NODE_ENV !== "production";
const apiOrigin = new URL(process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").origin;

// Content Security Policy. 'unsafe-inline' scripts are needed for Next.js hydration without
// nonces; moving to a nonce-based CSP via `proxy.ts` is a pre-launch hardening item.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  `connect-src 'self' ${apiOrigin}${isDev ? " ws: http://localhost:*" : ""}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  ...(isDev
    ? []
    : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]),
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  turbopack: {
    root: repoRoot,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // The Next.js dev badge sat over the phone tab bar.
  devIndicators: false,
  headers() {
    return Promise.resolve([{ source: "/:path*", headers: securityHeaders }]);
  },
  // Old routes from before the redesign now live in tabs. Query strings carry over.
  redirects() {
    const to = (source: string, destination: string) => ({ source, destination, permanent: true });
    return Promise.resolve([
      to("/best-card", "/coverage"),
      to("/ecosystem", "/coverage#points-pooling"),
      to("/fit", "/next?tab=compare"),
      to("/what-if", "/next?tab=what-if"),
      to("/planner", "/next"),
      to("/cards", "/next?tab=browse"),
      to("/transactions", "/spending?tab=history"),
      to("/transactions/import", "/spending?tab=import"),
      to("/recurring", "/spending?tab=recurring"),
      to("/household", "/settings?tab=household"),
      to("/wallet/credits", "/wallet?tab=credits"),
      to("/wallet/:id/terms", "/wallet/:id?tab=terms"),
      to("/wallet/:id/fee-check", "/wallet/:id?tab=fee-check"),
      to("/wallet/:id/credits", "/wallet/:id?tab=credits"),
      to("/wallet/:id/bonus", "/wallet/:id?tab=bonus"),
    ]);
  },
};

export default nextConfig;
