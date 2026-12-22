/**
 * Buttons in the content layer: filled capsules like iOS 26's bordered styles (prominent =
 * the one main action on a screen; tinted = secondary; plain = text). Floating buttons over
 * content use `GlassButton` instead.
 */
import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";

import { Glass } from "@/ui/glass";
import { haptic } from "@/ui/haptics";
import { Icon, type IconName } from "@/ui/icon";
import { Txt } from "@/ui/text";
import { HIT, RADIUS, SPACE, useTheme } from "@/ui/theme";

export interface ButtonProps {
  title: string;
  onPress: () => void;
  variant?: "prominent" | "tinted" | "plain" | "destructive";
  size?: "large" | "regular" | "small";
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  /** Stretch to the container's width (forms, sheets). */
  block?: boolean;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
}

const HEIGHT = { large: 52, regular: HIT, small: 32 } as const;

export function Button({
  title,
  onPress,
  variant = "prominent",
  size = "regular",
  icon,
  loading,
  disabled,
  block,
  accessibilityHint,
  style,
}: ButtonProps) {
  const { colors } = useTheme();
  const bg =
    variant === "prominent"
      ? colors.tint
      : variant === "tinted"
        ? colors.tintSoft
        : variant === "destructive"
          ? colors.destructiveSoft
          : "transparent";
  const fg =
    variant === "prominent"
      ? colors.onTint
      : variant === "destructive"
        ? colors.destructive
        : colors.tint;
  const inactive = Boolean(disabled) || Boolean(loading);
  return (
    <Pressable
      onPress={() => {
        if (variant === "prominent") haptic.tap();
        onPress();
      }}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: Boolean(loading) }}
      hitSlop={size === "small" ? 6 : 0}
      style={({ pressed }) => [
        styles.base,
        {
          backgroundColor: bg,
          minHeight: HEIGHT[size],
          paddingHorizontal: size === "small" ? SPACE.md : SPACE.xl,
        },
        block ? styles.block : styles.inline,
        pressed ? styles.pressed : null,
        inactive && !loading ? styles.disabled : null,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={styles.inner}>
          {icon ? (
            <Icon name={icon} size={size === "small" ? 14 : 17} color={fg} weight="semibold" />
          ) : null}
          <Txt
            variant={size === "small" ? "subheadline" : "body"}
            weight="600"
            style={{ color: fg }}
            numberOfLines={1}
          >
            {title}
          </Txt>
        </View>
      )}
    </Pressable>
  );
}

/** A round or capsule control floating over content or card art (Liquid Glass). */
export function GlassButton({
  icon,
  label,
  onPress,
  children,
}: {
  icon?: IconName;
  label: string;
  onPress: () => void;
  children?: ReactNode;
}) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={4}>
      <Glass interactive style={[styles.glass, children ? styles.glassWide : null]}>
        {icon ? <Icon name={icon} size={18} weight="semibold" /> : null}
        {children}
      </Glass>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: RADIUS.capsule,
    alignItems: "center",
    justifyContent: "center",
  },
  inline: { alignSelf: "flex-start" },
  block: { alignSelf: "stretch" },
  inner: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  pressed: { opacity: 0.75, transform: [{ scale: 0.98 }] },
  disabled: { opacity: 0.4 },
  glass: {
    minWidth: HIT,
    height: HIT,
    borderRadius: RADIUS.capsule,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: SPACE.sm,
  },
  glassWide: { paddingHorizontal: SPACE.lg },
});
