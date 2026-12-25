/**
 * Appearance: follow the system, or always light or dark. Applied with
 * `Appearance.setColorScheme`, which sets the app window's style, so the native tabs,
 * glass, sheets and iOS system colors (PlatformColor) all switch with it. The choice is a
 * device setting, kept on the device (expo-secure-store holds small values; it isn't
 * sensitive).
 */
import * as SecureStore from "expo-secure-store";
import { useSyncExternalStore } from "react";
import { Appearance } from "react-native";

export type AppearanceChoice = "system" | "light" | "dark";

export const APPEARANCE_OPTIONS: readonly { value: AppearanceChoice; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

const KEY = "rp.appearance";
let current: AppearanceChoice = "system";
const listeners = new Set<() => void>();

function isChoice(value: unknown): value is AppearanceChoice {
  return value === "system" || value === "light" || value === "dark";
}

function apply(choice: AppearanceChoice) {
  current = choice;
  Appearance.setColorScheme(choice === "system" ? "unspecified" : choice);
  for (const listener of listeners) listener();
}

/** At launch: re-apply the saved choice (before the first screen shows). */
export async function restoreAppearance(): Promise<void> {
  try {
    const saved = await SecureStore.getItemAsync(KEY);
    if (isChoice(saved) && saved !== "system") apply(saved);
  } catch {
    // Unreadable storage: keep following the system.
  }
}

export function setAppearance(choice: AppearanceChoice): void {
  apply(choice);
  void SecureStore.setItemAsync(KEY, choice).catch(() => undefined);
}

export function useAppearance(): AppearanceChoice {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
}
