import { createApiClient } from "@rp/api-client";

/**
 * Inlined at bundle time from EXPO_PUBLIC_API_URL (root .env, loaded by metro.config.js).
 * On a physical device use your computer's LAN IP; on the Android emulator, 10.0.2.2.
 * (Expo types `process.env` loosely, so narrow it to a string here.)
 */
const fromEnv: unknown = process.env.EXPO_PUBLIC_API_URL;
export const API_URL: string =
  typeof fromEnv === "string" && fromEnv !== "" ? fromEnv : "http://localhost:8000";

export const api = createApiClient({ baseUrl: API_URL });

/**
 * Accounts mode: every request carries `Authorization: Bearer <token>`. The token lives in
 * memory here and in the keychain (session-token.ts); the session provider keeps them in sync.
 */
let bearer: string | null = null;
let onUnauthorized: (() => void) | null = null;

export function setBearerToken(token: string | null): void {
  bearer = token;
}

/** Called when the API answers 401 with a token attached (expired or revoked). */
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorized = handler;
}

api.use({
  onRequest({ request }) {
    if (bearer) request.headers.set("Authorization", `Bearer ${bearer}`);
    return request;
  },
  onResponse({ response }) {
    if (response.status === 401 && bearer) onUnauthorized?.();
    return response;
  },
});
