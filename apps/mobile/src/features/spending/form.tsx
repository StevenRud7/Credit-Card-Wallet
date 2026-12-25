/**
 * Form pieces for the spending, recurring-bill and coding-report sheets that the Plan
 * controls (features/plan/controls.tsx: OptionRow, DateRow, SwitchRow, ...) don't cover:
 * a card chooser drawn with our card art, an action chip, and the sheet toolbar with its
 * discard guard. Candidates for src/ui once another area needs them.
 */
import { Stack, usePreventRemove, useRouter } from "expo-router";
import { useEffect, useState, type ReactNode } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { CardArt } from "@/components/card-art";
import type { WalletCard } from "@/features/spending/lib";
import { haptic } from "@/ui/haptics";
import { Icon } from "@/ui/icon";
import { Txt } from "@/ui/text";
import { RADIUS, SPACE, useTheme } from "@/ui/theme";

/**
 * Pick a wallet card by its art (a horizontal strip, like choosing a card in Wallet), plus
 * "Unknown card". `best` marks the card the engine ranks first for this purchase.
 */
export function CardChooser({
  cards,
  value,
  onChange,
  best,
  allowUnknown = true,
}: {
  cards: readonly WalletCard[];
  value: string;
  onChange: (cardId: string) => void;
  best?: string | null;
  allowUnknown?: boolean;
}) {
  const { colors } = useTheme();
  const choose = (id: string) => {
    if (id !== value) haptic.selection();
    onChange(id);
  };
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.chooser}
      accessibilityRole="radiogroup"
    >
      {cards.map((c) => {
        const selected = c.id === value;
        const name = c.nickname ?? c.card.name;
        return (
          <Pressable
            key={c.id}
            accessibilityRole="radio"
            accessibilityLabel={`${name}${best === c.id ? ", best for this purchase" : ""}`}
            accessibilityState={{ selected, checked: selected }}
            onPress={() => {
              choose(c.id);
            }}
            style={styles.cardOption}
          >
            <View
              style={[styles.cardFrame, { borderColor: selected ? colors.tint : "transparent" }]}
            >
              <CardArt
                size="sm"
                name={c.card.name}
                issuer={c.card.issuer}
                network={c.card.network}
                color={c.card.color}
                annualFeeCents={c.card.annual_fee_cents}
              />
              {selected ? (
                <View style={[styles.check, { backgroundColor: colors.tint }]}>
                  <Icon
                    name={{ ios: "checkmark", android: "check" }}
                    size={11}
                    color="#ffffff"
                    weight="bold"
                  />
                </View>
              ) : null}
            </View>
            <Txt variant="caption1" numberOfLines={2} center weight={selected ? "600" : "400"}>
              {name}
            </Txt>
            {best === c.id ? (
              <Txt variant="caption2" color="success" weight="600" center>
                Best
              </Txt>
            ) : null}
          </Pressable>
        );
      })}
      {allowUnknown ? (
        <Pressable
          accessibilityRole="radio"
          accessibilityLabel="Unknown card"
          accessibilityState={{ selected: value === "", checked: value === "" }}
          onPress={() => {
            choose("");
          }}
          style={styles.cardOption}
        >
          <View
            style={[
              styles.cardFrame,
              styles.unknown,
              {
                backgroundColor: colors.fill,
                borderColor: value === "" ? colors.tint : "transparent",
              },
            ]}
          >
            <Icon
              name={{ ios: "questionmark", android: "question_mark" }}
              size={18}
              color={colors.secondaryLabel}
            />
          </View>
          <Txt variant="caption1" center weight={value === "" ? "600" : "400"}>
            Unknown
          </Txt>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

/**
 * A capsule action chip (quick picks, quick-add presets, an active filter). Unlike the
 * Plan's on/off Chip, pressing it does something once.
 */
export function ActionChip({
  label,
  onPress,
  selected = false,
  icon,
  accessibilityLabel,
  accessibilityHint,
}: {
  label: string;
  onPress: () => void;
  selected?: boolean;
  icon?: ReactNode;
  accessibilityLabel?: string;
  accessibilityHint?: string;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      onPress={() => {
        haptic.selection();
        onPress();
      }}
      hitSlop={{ top: 4, bottom: 4 }}
      style={({ pressed }) => [
        styles.chip,
        { backgroundColor: selected ? colors.tint : colors.surface },
        pressed ? styles.pressed : null,
      ]}
    >
      {icon}
      <Txt
        variant="subheadline"
        weight="600"
        numberOfLines={1}
        style={{ color: selected ? colors.onTint : colors.label }}
      >
        {label}
      </Txt>
    </Pressable>
  );
}

/** Ask before throwing away edits (HIG: confirm discarding changes). */
export function confirmDiscard(onDiscard: () => void) {
  Alert.alert("Discard changes?", undefined, [
    { text: "Keep editing", style: "cancel" },
    { text: "Discard", style: "destructive", onPress: onDiscard },
  ]);
}

/**
 * For a form sheet route: while there are unsaved edits, swiping the sheet down or Cancel
 * asks first. `finish()` closes the sheet after a save (once the guard is off).
 */
export function useSheetGuard(dirty: boolean) {
  const router = useRouter();
  // Set after a save or a confirmed Discard: the guard turns off first, then the sheet
  // closes. (Re-dispatching the blocked action instead was blocked again, so Discard
  // just re-asked forever.)
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (done && router.canGoBack()) router.back();
  }, [done, router]);
  usePreventRemove(dirty && !done, () => {
    confirmDiscard(() => {
      setDone(true);
    });
  });
  return {
    cancel: () => {
      if (router.canGoBack()) router.back();
    },
    finish: () => {
      setDone(true);
    },
  };
}

/** Cancel on the leading edge, Save (bold "done" style) on the trailing edge, per the HIG. */
export function SheetToolbar({
  onCancel,
  onSave,
  saveLabel = "Save",
  canSave,
}: {
  onCancel: () => void;
  onSave: () => void;
  saveLabel?: string;
  canSave: boolean;
}) {
  return (
    <>
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button accessibilityLabel="Cancel" onPress={onCancel}>
          Cancel
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          variant="done"
          accessibilityLabel={saveLabel}
          disabled={!canSave}
          onPress={onSave}
        >
          {saveLabel}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
    </>
  );
}

const styles = StyleSheet.create({
  chooser: { paddingHorizontal: SPACE.lg, paddingVertical: SPACE.md, gap: SPACE.md },
  cardOption: { width: 84, gap: SPACE.xs, alignItems: "center" },
  cardFrame: {
    width: 80,
    borderWidth: 2.5,
    borderRadius: 10,
    padding: 1.5,
    borderCurve: "continuous",
  },
  // The same height as a framed card thumbnail (72 pt wide art + frame).
  unknown: { height: 53, alignItems: "center", justifyContent: "center" },
  check: {
    position: "absolute",
    right: -6,
    top: -6,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  chip: {
    minHeight: 36,
    paddingHorizontal: SPACE.lg,
    borderRadius: RADIUS.capsule,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.xs,
  },
  pressed: { opacity: 0.7 },
});
