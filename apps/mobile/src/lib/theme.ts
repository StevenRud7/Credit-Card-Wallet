import { themes, type Theme } from "@rp/design-tokens";
import { useColorScheme } from "react-native";

/** Shared design tokens for the current system color scheme. */
export function useTheme(): Theme {
  return useColorScheme() === "dark" ? themes.dark : themes.light;
}
