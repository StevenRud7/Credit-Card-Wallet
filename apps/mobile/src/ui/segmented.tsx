/**
 * A segmented control: the native SwiftUI one on iOS (Liquid Glass on iOS 26), a matching
 * capsule control elsewhere. Use it to switch views of the same content (2-5 short labels).
 */
import { Host, Picker, Text as SwiftText } from "@expo/ui/swift-ui";
import { pickerStyle, tag } from "@expo/ui/swift-ui/modifiers";
import { Platform, Pressable, StyleSheet, View } from "react-native";

import { haptic } from "@/ui/haptics";
import { Txt } from "@/ui/text";
import { RADIUS, useTheme } from "@/ui/theme";

export interface SegmentedProps<T extends string> {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  /** What the control chooses, for VoiceOver ("Date range"). */
  label: string;
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: SegmentedProps<T>) {
  const { colors } = useTheme();
  const choose = (next: T) => {
    if (next === value) return;
    haptic.selection();
    onChange(next);
  };
  if (Platform.OS === "ios") {
    return (
      <Host matchContents={{ vertical: true }} style={styles.host}>
        <Picker<string>
          label={label}
          selection={value}
          onSelectionChange={(next) => {
            choose(next as T);
          }}
          modifiers={[pickerStyle("segmented")]}
        >
          {options.map((o) => (
            <SwiftText key={o.value} modifiers={[tag(o.value)]}>
              {o.label}
            </SwiftText>
          ))}
        </Picker>
      </Host>
    );
  }
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={label}
      style={[styles.track, { backgroundColor: colors.fill }]}
    >
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => {
              choose(o.value);
            }}
            style={[styles.segment, selected ? { backgroundColor: colors.surface } : null]}
          >
            <Txt variant="footnote" weight={selected ? "600" : "500"} numberOfLines={1}>
              {o.label}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  host: { width: "100%" },
  track: { flexDirection: "row", borderRadius: RADIUS.capsule, padding: 3, gap: 3 },
  segment: {
    flex: 1,
    minHeight: 32,
    borderRadius: RADIUS.capsule,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },
});
