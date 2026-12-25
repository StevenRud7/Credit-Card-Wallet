/**
 * Inset grouped lists, as in iOS Settings and Wallet: sections on the grouped background,
 * rows at least 44 pt tall, separators inset past the leading icon, a chevron for drill-in.
 */
import { Children, Fragment, isValidElement, type ReactNode } from "react";
import {
  Pressable,
  StyleSheet,
  View,
  type ColorValue,
  type StyleProp,
  type ViewStyle,
} from "react-native";

import { haptic } from "@/ui/haptics";
import { Icon, type IconName } from "@/ui/icon";
import { Txt } from "@/ui/text";
import { HIT, RADIUS, SPACE, useTheme } from "@/ui/theme";

export interface SectionProps {
  /** Small header above the group ("Details"); `prominent` makes it a title ("Your cards"). */
  title?: string;
  prominent?: boolean;
  /** A control on the right of a prominent header ("See all"). */
  action?: ReactNode;
  /** Explanation under the group. */
  footer?: ReactNode;
  children: ReactNode;
  /** Children are rows (separators between them) or free content (padded, no separators). */
  kind?: "rows" | "content";
  style?: StyleProp<ViewStyle>;
}

export function Section({
  title,
  prominent,
  action,
  footer,
  children,
  kind = "rows",
  style,
}: SectionProps) {
  const { colors } = useTheme();
  const items = Children.toArray(children).filter(isValidElement);
  return (
    <View style={[styles.section, style]}>
      {title ? (
        <View style={[styles.header, prominent ? styles.headerProminent : null]}>
          <Txt
            accessibilityRole="header"
            variant={prominent ? "title3" : "footnote"}
            color={prominent ? "label" : "secondaryLabel"}
            weight={prominent ? "700" : "500"}
            style={styles.headerText}
          >
            {title}
          </Txt>
          {action}
        </View>
      ) : null}
      <View
        style={[
          styles.group,
          { backgroundColor: colors.surface },
          kind === "content" ? styles.content : null,
        ]}
      >
        {kind === "rows"
          ? items.map((child, i) => (
              <Fragment key={child.key ?? i}>
                {i > 0 ? (
                  <View style={[styles.separator, { backgroundColor: colors.separator }]} />
                ) : null}
                {child}
              </Fragment>
            ))
          : children}
      </View>
      {footer ? (
        <View style={styles.footer}>
          {typeof footer === "string" ? (
            <Txt variant="footnote" color="secondaryLabel">
              {footer}
            </Txt>
          ) : (
            footer
          )}
        </View>
      ) : null}
    </View>
  );
}

export interface RowProps {
  title: ReactNode;
  subtitle?: ReactNode;
  /** Value on the right ("$0", "On"). */
  detail?: ReactNode;
  /** A leading SF Symbol in a colored rounded square (Settings style) or plain. */
  icon?: IconName;
  iconColor?: ColorValue;
  /** Anything on the left instead of an icon (a small card swatch). */
  leading?: ReactNode;
  /** chevron: opens a screen; check: selected; or any node (a Switch). */
  accessory?: ReactNode;
  onPress?: () => void;
  destructive?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
}

export function Row({
  title,
  subtitle,
  detail,
  icon,
  iconColor,
  leading,
  accessory,
  onPress,
  destructive,
  disabled,
  accessibilityLabel,
  accessibilityHint,
}: RowProps) {
  const { colors } = useTheme();
  const body = (
    <>
      {leading ??
        (icon ? (
          <View style={[styles.iconTile, { backgroundColor: iconColor ?? colors.tint }]}>
            <Icon name={icon} size={17} color="#ffffff" weight="semibold" />
          </View>
        ) : null)}
      <View style={styles.text}>
        {typeof title === "string" ? (
          <Txt color={destructive ? "destructive" : onPress && !accessory ? "tint" : "label"}>
            {title}
          </Txt>
        ) : (
          title
        )}
        {subtitle ? (
          typeof subtitle === "string" ? (
            <Txt variant="subheadline" color="secondaryLabel">
              {subtitle}
            </Txt>
          ) : (
            subtitle
          )
        ) : null}
      </View>
      {detail !== undefined ? (
        typeof detail === "string" ? (
          <Txt color="secondaryLabel" numeric style={styles.detail} numberOfLines={1}>
            {detail}
          </Txt>
        ) : (
          detail
        )
      ) : null}
      {accessory === "chevron" ? (
        <Icon
          name={{ ios: "chevron.right", android: "chevron_right" }}
          size={13}
          color={colors.tertiaryLabel}
          weight="bold"
        />
      ) : accessory === "check" ? (
        <Icon
          name={{ ios: "checkmark", android: "check" }}
          size={16}
          color={colors.tint}
          weight="semibold"
        />
      ) : (
        accessory
      )}
    </>
  );
  if (!onPress) {
    return (
      <View
        style={styles.row}
        accessible={accessibilityLabel !== undefined}
        accessibilityLabel={accessibilityLabel}
      >
        {body}
      </View>
    );
  }
  return (
    <Pressable
      onPress={() => {
        if (accessory === "check") haptic.selection();
        onPress();
      }}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!disabled, selected: accessory === "check" }}
      style={({ pressed }) => [
        styles.row,
        pressed ? { backgroundColor: colors.fill } : null,
        disabled ? styles.disabled : null,
      ]}
    >
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  section: { gap: SPACE.sm },
  header: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    paddingHorizontal: SPACE.lg,
  },
  headerProminent: { paddingHorizontal: SPACE.xs },
  headerText: { flexShrink: 1 },
  group: { borderRadius: RADIUS.section, overflow: "hidden", borderCurve: "continuous" },
  content: { padding: SPACE.lg, gap: SPACE.md },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: SPACE.lg },
  footer: { paddingHorizontal: SPACE.lg },
  row: {
    minHeight: HIT + 8,
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.md - 2,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.md,
  },
  iconTile: {
    width: 30,
    height: 30,
    borderRadius: 8,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
  },
  // minWidth 0: long titles and badges wrap inside the row instead of pushing it wider.
  text: { flex: 1, minWidth: 0, gap: 2 },
  detail: { maxWidth: "45%" },
  disabled: { opacity: 0.4 },
});
