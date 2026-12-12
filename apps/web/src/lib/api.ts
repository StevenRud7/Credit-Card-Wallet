import { createApiClient } from "@rp/api-client";

/** Inlined at build time by Next.js (see next.config.ts, which loads the root .env). */
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export const CSRF_COOKIE = "rp_csrf";
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** Read a cookie by name (the API's CSRF cookie is readable on purpose; the session isn't). */
export function readCookie(name: string, cookies: string): string | undefined {
  for (const part of cookies.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return undefined;
}

export const api = createApiClient({ baseUrl: API_URL, credentials: "include" });

// Double-submit CSRF: echo the rp_csrf cookie on every state-changing request.
api.use({
  onRequest({ request }) {
    if (SAFE_METHODS.has(request.method) || typeof document === "undefined") return request;
    const token = readCookie(CSRF_COOKIE, document.cookie);
    if (token) request.headers.set("X-CSRF-Token", token);
    return request;
  },
});
