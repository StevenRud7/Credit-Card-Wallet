/**
 * Form and content pieces the Plan screens share. Candidates for src/ui once another area
 * needs them: a native menu picker row, a date row, a switch row, bullet reasons, a search
 * field, toggle chips, a figures grid and a disclosure.
 */
import { Host, Picker, Text as SwiftText } from "@expo/ui/swift-ui";
import { labelsHidden, pickerStyle, tag } from "@expo/ui/swift-ui/modifiers";
import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { formatDate } from "@rp/shared/format";
import { useState, type ReactNode } from "react";
import { Platform, Pressable, StyleSheet, Switch, TextInput, View } from "react-native";

import { dateToIso, isoToDate } from "@/features/plan/logic";
import { haptic } from "@/ui/haptics";
import { Icon, type IconName } from "@/ui/icon";
import { Txt, TYPE, type TextColor } from "@/ui/text";
import { HIT, RADIUS, SPACE, useTheme } from "@/ui/theme";

export interface Option<T extends string> {
  value: T;
  label: string;
}

/**
 * A row with a label and the current choice; tapping opens the native menu (iOS) or an
 * inline list (elsewhere). For choices from a list: score range, member, category.
 */
export function OptionRow<T extends string>({
  label,
  options,
  value,
  onChange,
  hideLabel = false,
}: {
  label: string;
  options: readonly Option<T>[];
  value: T;
  onChange: (value: T) => void;
  /** The menu fills the row on its own (the label is still read by VoiceOver). */
  hideLabel?: boolean;
}) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value)?.label ?? "";
  const choose = (next: T) => {
    setOpen(false);
    if (next === value) return;
    haptic.selection();
    onChange(next);
  };
  if (Platform.OS === "ios") {
    return (
      <View style={[styles.row, hideLabel ? styles.rowTight : null]}>
        {hideLabel ? null : <Txt style={styles.flex}>{label}</Txt>}
        <Host matchContents>
          <Picker<string>
            label={label}
            selection={value}
            onSelectionChange={(next) => {
              choose(next as T);
            }}
            modifiers={[pickerStyle("menu"), labelsHidden()]}
          >
            {options.map((o) => (
              <SwiftText key={o.value} modifiers={[tag(o.value)]}>
                {o.label}
              </SwiftText>
            ))}
          </Picker>
        </Host>
      </View>
    );
  }
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${current}`}
        accessibilityState={{ expanded: open }}
        onPress={() => {
          setOpen(!open);
        }}
        style={({ pressed }) => [styles.row, pressed ? { backgroundColor: colors.fill } : null]}
      >
        <Txt style={styles.flex}>{label}</Txt>
        <Txt color="tint">{current}</Txt>
      </Pressable>
      {open
        ? options.map((o) => (
            <Pressable
              key={o.value}
              accessibilityRole="button"
              accessibilityState={{ selected: o.value === value }}
              onPress={() => {
                choose(o.value);
              }}
              style={[styles.row, styles.option]}
            >
              <Txt style={styles.flex}>{o.label}</Txt>
              {o.value === value ? (
                <Icon name={{ ios: "checkmark", android: "check" }} size={16} color={colors.tint} />
              ) : null}
            </Pressable>
          ))
        : null}
    </View>
  );
}

/** A calendar date: the compact native picker on iOS, the system dialog on Android. */
export function DateRow({
  label,
  value,
  onChange,
  min,
  max,
}: {
  label: string;
  /** YYYY-MM-DD */
  value: string;
  onChange: (iso: string) => void;
  min?: string;
  max?: string;
}) {
  const { colors, dark } = useTheme();
  const date = isoToDate(value);
  const bounds = {
    minimumDate: min ? isoToDate(min) : undefined,
    maximumDate: max ? isoToDate(max) : undefined,
  };
  if (Platform.OS === "ios") {
    return (
      <View style={styles.row}>
        <Txt style={styles.flex}>{label}</Txt>
        <DateTimePicker
          value={date}
          mode="date"
          display="compact"
          accentColor={colors.tint}
          themeVariant={dark ? "dark" : "light"}
          accessibilityLabel={label}
          onValueChange={(_event, next) => {
            onChange(dateToIso(next));
          }}
          {...bounds}
        />
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${formatDate(value)}`}
      onPress={() => {
        DateTimePickerAndroid.open({
          value: date,
          mode: "date",
          onValueChange: (_event, next) => {
            onChange(dateToIso(next));
          },
          ...bounds,
        });
      }}
      style={styles.row}
    >
      <Txt style={styles.flex}>{label}</Txt>
      <Txt color="tint">{formatDate(value)}</Txt>
    </Pressable>
  );
}

/** An on/off row with the system switch. */
export function SwitchRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.row}>
      <Txt style={styles.flex}>{label}</Txt>
      <Switch
        accessibilityLabel={label}
        value={value}
        trackColor={{ true: colors.tint }}
        onValueChange={(next) => {
          haptic.selection();
          onChange(next);
        }}
      />
    </View>
  );
}

/** A short bulleted list: why a card is recommended, or what's holding it back. */
export function Reasons({
  lines,
  color = "label",
  title,
}: {
  lines: readonly string[];
  color?: TextColor;
  title?: string;
}) {
  if (lines.length === 0) return null;
  return (
    <View style={styles.reasons}>
      {title ? (
        <Txt variant="footnote" color="secondaryLabel" weight="600">
          {title}
        </Txt>
      ) : null}
      {lines.map((line) => (
        <View key={line} style={styles.bullet} accessible accessibilityLabel={line}>
          <Txt variant="subheadline" color={color}>
            •
          </Txt>
          <Txt variant="subheadline" color={color} style={styles.flex}>
            {line}
          </Txt>
        </View>
      ))}
    </View>
  );
}

/** A rounded search field (iOS search bar look) for picking catalog cards. */
export function SearchField({
  value,
  onChange,
  placeholder,
  label,
}: {
  value: string;
  onChange: (text: string) => void;
  placeholder: string;
  label: string;
}) {
  const { colors } = useTheme();
  return (
    <View style={[styles.search, { backgroundColor: colors.fill }]}>
      <Icon
        name={{ ios: "magnifyingglass", android: "search" }}
        size={16}
        color={colors.secondaryLabel}
      />
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.secondaryLabel}
        selectionColor={colors.tint}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        clearButtonMode="while-editing"
        maxFontSizeMultiplier={2}
        style={[TYPE.body, styles.searchInput, { color: colors.label }]}
      />
    </View>
  );
}

/** A capsule chip, at least 44 pt tall: on/off for wallet cards, a remove button for added ones. */
export function Chip({
  label,
  selected,
  icon,
  onPress,
  accessibilityLabel,
  role = "switch",
}: {
  label: string;
  selected: boolean;
  icon?: IconName;
  onPress: () => void;
  accessibilityLabel?: string;
  role?: "switch" | "button";
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={role === "switch" ? { checked: selected } : undefined}
      onPress={() => {
        haptic.selection();
        onPress();
      }}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: selected ? colors.tintSoft : colors.fill,
          borderColor: selected ? colors.tint : "transparent",
        },
        pressed ? styles.pressed : null,
      ]}
    >
      {icon ? (
        <Icon
          name={icon}
          size={14}
          color={selected ? colors.tint : colors.secondaryLabel}
          weight="semibold"
        />
      ) : null}
      <Txt
        variant="subheadline"
        weight="600"
        color={selected ? "tint" : "secondaryLabel"}
        numberOfLines={1}
        style={selected ? null : styles.struck}
      >
        {label}
      </Txt>
    </Pressable>
  );
}

export function ChipGroup({ children }: { children: ReactNode }) {
  return <View style={styles.chips}>{children}</View>;
}

/** Label-over-value pairs in a two-column grid (inside a content section). */
export function Figures({
  items,
}: {
  items: { label: string; value: string; note?: string; color?: TextColor }[];
}) {
  return (
    <View style={styles.figures}>
      {items.map((f) => (
        <View
          key={f.label}
          style={styles.figure}
          accessible
          accessibilityLabel={`${f.label}: ${f.value}${f.note ? `, ${f.note}` : ""}`}
        >
          <Txt variant="footnote" color="secondaryLabel">
            {f.label}
          </Txt>
          <Txt variant="title3" weight="700" numeric color={f.color ?? "label"}>
            {f.value}
          </Txt>
          {f.note ? (
            <Txt variant="caption1" color="secondaryLabel">
              {f.note}
            </Txt>
          ) : null}
        </View>
      ))}
    </View>
  );
}

/** A tappable "Show …" line that reveals more detail in place. */
export function Disclosure({ title, children }: { title: string; children: ReactNode }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.disclosure}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => {
          setOpen(!open);
        }}
        style={styles.disclosureButton}
      >
        <Txt variant="subheadline" color="tint" weight="600" style={styles.flex}>
          {title}
        </Txt>
        <Icon
          name={
            open
              ? { ios: "chevron.up", android: "expand_less" }
              : { ios: "chevron.down", android: "expand_more" }
          }
          size={13}
          color={colors.tint}
          weight="bold"
        />
      </Pressable>
      {open ? children : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: {
    minHeight: HIT + 8,
    paddingHorizontal: SPACE.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.md,
  },
  rowTight: { paddingHorizontal: SPACE.sm },
  option: { paddingLeft: SPACE.xxl },
  reasons: { gap: 4 },
  bullet: { flexDirection: "row", gap: SPACE.sm },
  search: {
    minHeight: HIT,
    borderRadius: RADIUS.control,
    borderCurve: "continuous",
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    paddingHorizontal: SPACE.md,
  },
  searchInput: { flex: 1, paddingVertical: SPACE.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm },
  chip: {
    minHeight: HIT,
    maxWidth: "100%",
    borderRadius: RADIUS.capsule,
    borderWidth: 1,
    paddingHorizontal: SPACE.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  struck: { textDecorationLine: "line-through" },
  pressed: { opacity: 0.7 },
  figures: { flexDirection: "row", flexWrap: "wrap", rowGap: SPACE.md },
  figure: { width: "50%", paddingRight: SPACE.sm, gap: 1 },
  disclosure: { gap: SPACE.sm },
  disclosureButton: { minHeight: HIT, flexDirection: "row", alignItems: "center", gap: SPACE.sm },
});
