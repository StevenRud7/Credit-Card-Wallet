/** Form rows for inset grouped sections: a label and a text input, 44 pt tall or more. */
import { forwardRef } from "react";
import {
  StyleSheet,
  TextInput,
  View,
  type TextInputInstance,
  type TextInputProps,
} from "react-native";

import { Txt, TYPE } from "@/ui/text";
import { HIT, SPACE, useTheme } from "@/ui/theme";

export interface FieldProps extends TextInputProps {
  label: string;
  /** Shown under the field in red; also read by VoiceOver. */
  error?: string | null;
  /** Show the label above the input (long values) instead of beside it. */
  stacked?: boolean;
}

export const Field = forwardRef<TextInputInstance, FieldProps>(function Field(
  { label, error, stacked, style, ...input },
  ref,
) {
  const { colors } = useTheme();
  return (
    <View style={styles.wrap}>
      <View style={[styles.row, stacked ? styles.stacked : null]}>
        <Txt
          style={stacked ? null : styles.label}
          variant={stacked ? "footnote" : "body"}
          color={stacked ? "secondaryLabel" : "label"}
        >
          {label}
        </Txt>
        <TextInput
          ref={ref}
          accessibilityLabel={label}
          accessibilityHint={error ?? undefined}
          placeholderTextColor={colors.tertiaryLabel}
          selectionColor={colors.tint}
          maxFontSizeMultiplier={2}
          style={[
            TYPE.body,
            styles.input,
            stacked ? styles.inputStacked : null,
            { color: colors.label },
            style,
          ]}
          {...input}
        />
      </View>
      {error ? (
        <Txt variant="footnote" color="destructive" style={styles.error}>
          {error}
        </Txt>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: SPACE.lg },
  row: { minHeight: HIT + 8, flexDirection: "row", alignItems: "center", gap: SPACE.md },
  stacked: { flexDirection: "column", alignItems: "stretch", gap: 2, paddingVertical: SPACE.sm },
  label: { minWidth: 96 },
  input: { flex: 1, textAlign: "right", paddingVertical: SPACE.md },
  inputStacked: { textAlign: "left", paddingVertical: 4 },
  error: { paddingBottom: SPACE.sm },
});
