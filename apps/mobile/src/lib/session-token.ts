/**
 * Accounts-mode session token storage (PROJECT_BRIEF.md 10.1): the opaque bearer token is
 * kept ONLY in the OS keychain/keystore via expo-secure-store, never in AsyncStorage.
 * Unused while AUTH_MODE=dev_local; login screens arrive in Phase 1/3.
 */
import * as SecureStore from "expo-secure-store";

const KEY = "rp.session_token";

export function readSessionToken(): Promise<string | null> {
  return SecureStore.getItemAsync(KEY);
}

export function saveSessionToken(token: string): Promise<void> {
  return SecureStore.setItemAsync(KEY, token, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

export function clearSessionToken(): Promise<void> {
  return SecureStore.deleteItemAsync(KEY);
}
