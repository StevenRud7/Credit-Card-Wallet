import { createApiClient } from "@rp/api-client";

/** Inlined at build time by Next.js (see next.config.ts, which loads the root .env). */
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export const api = createApiClient({ baseUrl: API_URL, credentials: "include" });
