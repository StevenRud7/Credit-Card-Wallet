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
