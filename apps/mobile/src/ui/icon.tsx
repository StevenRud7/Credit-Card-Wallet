import { SymbolView, type SymbolViewProps } from "expo-symbols";
import type { ColorValue } from "react-native";

import { useTheme } from "@/ui/theme";

export type IconName = SymbolViewProps["name"];

/**
 * An SF Symbol on iOS (Material Symbol on Android via `{ ios, android }` names). Decorative
 * by default: give `label` when the icon is the only thing that says what a control does.
 */
export function Icon({
  name,
  size = 20,
  color,
  weight = "medium",
  label,
}: {
  name: IconName;
  size?: number;
  color?: ColorValue;
  weight?: "regular" | "medium" | "semibold" | "bold";
  label?: string;
}) {
  const { colors } = useTheme();
  return (
    <SymbolView
      name={name}
      size={size}
      tintColor={color ?? colors.label}
      weight={weight}
      type="monochrome"
      style={{ width: size, height: size }}
      accessible={label !== undefined}
      accessibilityLabel={label}
      importantForAccessibility={label === undefined ? "no-hide-descendants" : "yes"}
    />
  );
}
