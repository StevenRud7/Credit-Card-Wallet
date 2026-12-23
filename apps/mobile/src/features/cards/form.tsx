/**
 * Form pieces for the Cards area that Plan's controls (features/plan/controls) don't cover:
 * a native page sheet with iOS 26 close/confirm buttons, an optional date row, a rate pill,
 * label/value facts and an inline error. Candidates for promotion to src/ui.
 */
import { todayIso } from "@rp/shared/format";
import { useRef, type ReactNode } from "react";
import { Alert, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";

import Swipeable, { type SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";

import { DateRow } from "@/features/plan/controls";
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
 * An optional date (a bonus deadline, a rule's end): "None" until set, then the system
 * date picker (Plan's DateRow) with a clear button.
 */
export function OptionalDateRow({
  label,
  value,
  onChange,
  min,
  max,
  placeholder = "None",
}: {
  label: string;
  value: string | null;
  onChange: (iso: string | null) => void;
  min?: string;
  max?: string;
  placeholder?: string;
}) {
  const { colors } = useTheme();
  if (!value) {
    return (
      <Row
        title={label}
        detail={placeholder}
        accessibilityLabel={`${label}: ${placeholder}`}
        accessibilityHint="Set a date"
        onPress={() => {
          haptic.selection();
          const today = todayIso();
          onChange(max && today > max ? max : min && today < min ? min : today);
        }}
      />
    );
  }
  return (
    <View style={styles.dateRow}>
      <View style={styles.flex}>
        <DateRow label={label} value={value} onChange={onChange} min={min} max={max} />
      </View>
      <Pressable
        onPress={() => {
          haptic.selection();
          onChange(null);
        }}
        accessibilityRole="button"
        accessibilityLabel={`Clear ${label}`}
        hitSlop={10}
        style={styles.clear}
      >
        <Icon
          name={{ ios: "xmark.circle.fill", android: "cancel" }}
          size={18}
          color={colors.tertiaryLabel}
        />
      </Pressable>
    </View>
  );
}

/**
 * Swipe a row left to reveal Remove (then the caller confirms). VoiceOver gets the same
 * action from the rotor.
 */
export function SwipeToRemove({
  label,
  onRemove,
  children,
}: {
  label: string;
  onRemove: () => void;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  const swipe = useRef<SwipeableMethods>(null);
  const remove = () => {
    swipe.current?.close();
    onRemove();
  };
  return (
    <Swipeable
      ref={swipe}
      friction={2}
      rightThreshold={40}
      overshootRight={false}
      renderRightActions={() => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Remove ${label}`}
          onPress={remove}
          style={[styles.swipeAction, { backgroundColor: colors.destructive }]}
        >
          <Icon name={{ ios: "trash.fill", android: "delete" }} size={18} color="#ffffff" />
          <Txt variant="footnote" weight="600" style={styles.swipeText}>
            Remove
          </Txt>
        </Pressable>
      )}
    >
      <View
        accessibilityActions={[{ name: "remove", label: "Remove" }]}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === "remove") remove();
        }}
        style={{ backgroundColor: colors.surface }}
      >
        {children}
      </View>
    </Swipeable>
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
  dateRow: { flexDirection: "row", alignItems: "center" },
  flex: { flex: 1 },
  clear: { paddingRight: SPACE.lg },
  swipeAction: { width: 88, alignItems: "center", justifyContent: "center", gap: 2 },
  swipeText: { color: "#ffffff" },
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
