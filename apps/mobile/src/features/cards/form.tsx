/**
 * Form pieces for the Cards area: a native page sheet with iOS 26 close/confirm buttons,
 * a date row with the compact system date picker, a switch row, a single-choice list and
 * a plain bulleted list. Candidates for promotion to src/ui.
 */
import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { formatDate } from "@rp/shared/format";
import { useState, type ReactNode } from "react";
import {
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  View,
} from "react-native";

import { fromIso, toIso } from "@/features/cards/wallet-data";
import { Glass } from "@/ui/glass";
import { haptic } from "@/ui/haptics";
import { Icon } from "@/ui/icon";
import { Row } from "@/ui/list";
import { Txt } from "@/ui/text";
import { HIT, RADIUS, SPACE, useTheme } from "@/ui/theme";

/** Ask before throwing away edits (HIG: confirm discarding unsaved changes). */
export function confirmDiscard(onDiscard: () => void, what = "changes"): void {
  Alert.alert(`Discard ${what}?`, "What you entered won't be saved.", [
    { text: "Keep editing", style: "cancel" },
    { text: "Discard", style: "destructive", onPress: onDiscard },
  ]);
}

function SheetButton({
  icon,
  label,
  onPress,
  prominent,
  disabled,
}: {
  icon: "xmark" | "checkmark";
  label: string;
  onPress: () => void;
  prominent?: boolean;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled) }}
      hitSlop={4}
      style={disabled ? styles.disabled : null}
    >
      <Glass
        interactive
        tint={prominent && !disabled ? colors.tint : undefined}
        style={styles.round}
      >
        <Icon
          name={{ ios: icon, android: icon === "xmark" ? "close" : "check" }}
          size={17}
          weight="semibold"
          color={prominent && !disabled ? colors.onTint : colors.label}
        />
      </Glass>
    </Pressable>
  );
}

/**
 * A form in a native page sheet (swipe down to dismiss; the sheet asks before discarding
 * edits). Close on the leading edge, confirm on the trailing edge, as in iOS 26.
 */
export function FormSheet({
  visible,
  title,
  onClose,
  onSave,
  saveLabel = "Save",
  canSave = true,
  saving = false,
  dirty = false,
  children,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  onSave?: () => void;
  saveLabel?: string;
  canSave?: boolean;
  saving?: boolean;
  dirty?: boolean;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  const close = () => {
    if (dirty) confirmDiscard(onClose);
    else onClose();
  };
  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      allowSwipeDismissal={!dirty}
      onRequestClose={close}
    >
      <View style={[styles.sheet, { backgroundColor: colors.background }]}>
        <View style={styles.bar}>
          <SheetButton icon="xmark" label="Cancel" onPress={close} />
          <Txt variant="headline" center numberOfLines={1} style={styles.barTitle}>
            {title}
          </Txt>
          {onSave ? (
            <SheetButton
              icon="checkmark"
              label={saveLabel}
              prominent
              disabled={!canSave || saving}
              onPress={() => {
                haptic.tap();
                onSave();
              }}
            />
          ) : (
            <View style={styles.round} />
          )}
        </View>
        <ScrollView
          contentInsetAdjustmentBehavior="automatic"
          automaticallyAdjustKeyboardInsets
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          contentContainerStyle={styles.content}
        >
          {children}
        </ScrollView>
      </View>
    </Modal>
  );
}

/**
 * A date in a grouped row: the compact system picker on iOS (tap for the calendar), the
 * Material dialog on Android. Optional dates show "None" and a clear button.
 */
export function DateRow({
  label,
  value,
  onChange,
  maximumDate,
  minimumDate,
  optional,
  placeholder = "None",
}: {
  label: string;
  value: string | null;
  onChange: (iso: string | null) => void;
  maximumDate?: string;
  minimumDate?: string;
  optional?: boolean;
  placeholder?: string;
}) {
  const { colors } = useTheme();
  const max = maximumDate ? fromIso(maximumDate) : undefined;
  const min = minimumDate ? fromIso(minimumDate) : undefined;
  const set = (date: Date) => {
    haptic.selection();
    onChange(toIso(date));
  };
  const clear =
    optional && value ? (
      <Pressable
        onPress={() => {
          haptic.selection();
          onChange(null);
        }}
        accessibilityRole="button"
        accessibilityLabel={`Clear ${label}`}
        hitSlop={10}
      >
        <Icon
          name={{ ios: "xmark.circle.fill", android: "cancel" }}
          size={18}
          color={colors.tertiaryLabel}
        />
      </Pressable>
    ) : null;

  if (Platform.OS === "ios" && value) {
    return (
      <Row
        title={label}
        accessibilityLabel={undefined}
        accessory={
          <View style={styles.dateRight}>
            <DateTimePicker
              value={fromIso(value)}
              mode="date"
              display="compact"
              accentColor={colors.tint}
              maximumDate={max}
              minimumDate={min}
              accessibilityLabel={label}
              onValueChange={(_, date) => {
                set(date);
              }}
            />
            {clear}
          </View>
        }
      />
    );
  }
  const open = () => {
    const start = value ? fromIso(value) : (max ?? new Date());
    if (Platform.OS === "android") {
      DateTimePickerAndroid.open({
        value: start,
        mode: "date",
        maximumDate: max,
        minimumDate: min,
        onValueChange: (_, date) => {
          set(date);
        },
      });
    } else {
      // iOS with no value yet: start from today (or the latest allowed date).
      set(start);
    }
  };
  return (
    <Row
      title={label}
      detail={value ? formatDate(value) : placeholder}
      accessory={clear}
      onPress={open}
      accessibilityLabel={`${label}: ${value ? formatDate(value) : placeholder}`}
      accessibilityHint={value ? "Change the date" : "Set a date"}
    />
  );
}

/** An on/off setting in a grouped row, with an optional explanation. */
export function SwitchRow({
  title,
  subtitle,
  value,
  onValueChange,
  disabled,
}: {
  title: string;
  subtitle?: string;
  value: boolean;
  onValueChange: (on: boolean) => void;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Row
      title={title}
      subtitle={subtitle}
      accessory={
        <Switch
          value={value}
          disabled={disabled}
          trackColor={{ true: colors.tint }}
          accessibilityLabel={title}
          accessibilityHint={subtitle}
          onValueChange={(on) => {
            haptic.selection();
            onValueChange(on);
          }}
        />
      }
    />
  );
}

/**
 * A picker as a collapsible list of rows with a checkmark (iOS Settings style). Collapsed
 * it shows the current choice; tap to expand.
 */
export function ChoiceRows<T extends string>({
  label,
  options,
  value,
  onChange,
  placeholder = "Choose",
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T | null;
  onChange: (value: T) => void;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value);
  return (
    <>
      <Row
        title={label}
        detail={current?.label ?? placeholder}
        accessory={
          <Icon
            name={{
              ios: open ? "chevron.up" : "chevron.down",
              android: open ? "expand_less" : "expand_more",
            }}
            size={13}
            weight="bold"
          />
        }
        accessibilityLabel={`${label}: ${current?.label ?? placeholder}`}
        accessibilityHint={open ? "Hide the choices" : "Show the choices"}
        onPress={() => {
          setOpen((v) => !v);
        }}
      />
      {open
        ? options.map((o) => (
            <Row
              key={o.value}
              title={<Txt style={styles.indent}>{o.label}</Txt>}
              accessory={o.value === value ? "check" : <View style={styles.checkSpace} />}
              accessibilityLabel={o.label}
              onPress={() => {
                haptic.selection();
                onChange(o.value);
                setOpen(false);
              }}
            />
          ))
        : null}
    </>
  );
}

/** Plain bullet points (the API's reasons). */
export function Bullets({ items }: { items: readonly string[] }) {
  const { colors } = useTheme();
  if (items.length === 0) return null;
  return (
    <View style={styles.bullets}>
      {items.map((item) => (
        <View key={item} style={styles.bullet}>
          <View style={[styles.dot, { backgroundColor: colors.secondaryLabel }]} />
          <Txt variant="subheadline" style={styles.bulletText}>
            {item}
          </Txt>
        </View>
      ))}
    </View>
  );
}

/** A rate in a tinted pill ("3x", "2%"). */
export function RatePill({ rate }: { rate: string }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.pill, { backgroundColor: colors.tintSoft }]}>
      <Txt variant="subheadline" weight="700" numeric style={{ color: colors.tint }}>
        {rate}
      </Txt>
    </View>
  );
}

/** Label/value pairs inside a content section (fee windows, bonus pace). */
export function Facts({ rows }: { rows: readonly (readonly [string, string])[] }) {
  return (
    <View style={styles.facts}>
      {rows.map(([label, value]) => (
        <View key={label} style={styles.fact} accessible accessibilityLabel={`${label}: ${value}`}>
          <Txt variant="subheadline" color="secondaryLabel" style={styles.factLabel}>
            {label}
          </Txt>
          <Txt variant="subheadline" numeric style={styles.factValue}>
            {value}
          </Txt>
        </View>
      ))}
    </View>
  );
}

/** A short inline error under a form or a control. */
export function InlineError({ message }: { message: string | null | undefined }) {
  if (!message) return null;
  return (
    <Txt variant="footnote" color="destructive" accessibilityRole="alert" style={styles.error}>
      {message}
    </Txt>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1 },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SPACE.lg,
    paddingTop: SPACE.lg,
    paddingBottom: SPACE.sm,
    gap: SPACE.md,
  },
  barTitle: { flex: 1 },
  round: {
    width: HIT,
    height: HIT,
    borderRadius: RADIUS.capsule,
    alignItems: "center",
    justifyContent: "center",
  },
  disabled: { opacity: 0.5 },
  content: {
    paddingHorizontal: SPACE.lg,
    paddingTop: SPACE.md,
    paddingBottom: SPACE.section * 2,
    gap: SPACE.xxl,
  },
  dateRight: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  indent: { paddingLeft: SPACE.sm },
  checkSpace: { width: 16 },
  bullets: { gap: SPACE.xs },
  bullet: { flexDirection: "row", gap: SPACE.sm, alignItems: "flex-start" },
  dot: { width: 5, height: 5, borderRadius: 3, marginTop: 8 },
  bulletText: { flex: 1 },
  pill: {
    minWidth: 48,
    paddingHorizontal: SPACE.sm,
    paddingVertical: 3,
    borderRadius: 8,
    borderCurve: "continuous",
    alignItems: "center",
  },
  facts: { gap: SPACE.xs },
  fact: { flexDirection: "row", justifyContent: "space-between", gap: SPACE.md },
  factLabel: { flexShrink: 1 },
  factValue: { textAlign: "right" },
  error: { paddingHorizontal: SPACE.lg },
});
