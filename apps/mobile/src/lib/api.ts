import { createApiClient } from "@rp/api-client";
import Constants from "expo-constants";

import { resolveApiUrl } from "@/lib/api-url";

/**
 * EXPO_PUBLIC_API_URL is inlined at bundle time (root .env, loaded by metro.config.js). In
 * development a local address is re-pointed at the computer Expo Go loaded the app from, so
 * the phone always uses a reachable IP (see api-url.ts). Expo types `process.env` loosely,
 * so narrow it to a string here.
 */
const fromEnv: unknown = process.env.EXPO_PUBLIC_API_URL;
export const API_URL: string = resolveApiUrl({
  envUrl: typeof fromEnv === "string" ? fromEnv : undefined,
  hostUri: Constants.expoConfig?.hostUri,
  dev: __DEV__,
});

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
