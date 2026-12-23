/**
 * Which spending Compare and What if use (the web's SpendingControls): logged spending or a
 * yearly budget by category, how much of the credits you'd use, and the household member.
 */
import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { OptionRow, type Option } from "@/features/plan/controls";
import { useCategories, useHouseholdMembers } from "@/features/plan/data";
import { spendingInput, type SpendingState } from "@/features/plan/logic";
import { Button } from "@/ui/button";
import { haptic } from "@/ui/haptics";
import { Icon } from "@/ui/icon";
import { Row, Section } from "@/ui/list";
import { Txt, TYPE } from "@/ui/text";
import { HIT, SPACE, useTheme } from "@/ui/theme";

const USAGE: Option<string>[] = Array.from({ length: 11 }, (_, i) => ({
  value: String(i * 10),
  label: `${i * 10}%`,
}));

/** The household picker: hidden for a one-person household. `""` means the primary member. */
export function useMemberOptions(): Option<string>[] {
  const members = useHouseholdMembers().data?.members ?? [];
  if (members.length <= 1) return [];
  return [...members]
    .sort((a, b) => Number(b.is_primary) - Number(a.is_primary))
    .map((m) => ({
      value: m.is_primary ? "" : m.id,
      label: m.is_primary ? `${m.name} (you)` : m.name,
    }));
}

export function SpendingControls({
  value,
  onChange,
}: {
  value: SpendingState;
  onChange: (next: SpendingState) => void;
}) {
  const { colors } = useTheme();
  const categories = useCategories();
  const memberOptions = useMemberOptions();
  const names = new Map((categories.data ?? []).map((c) => [c.slug, c.name]));
  const categoryOptions: Option<string>[] = [
    { value: "", label: "Choose a category" },
    ...(categories.data ?? []).map((c) => ({ value: c.slug, label: c.name })),
  ];
  const set = (patch: Partial<SpendingState>) => {
    onChange({ ...value, ...patch });
  };
  const setRow = (i: number, patch: Partial<SpendingState["rows"][number]>) => {
    set({ rows: value.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  };
  const input = spendingInput(value);
  const problem = value.source === "profile" && "error" in input ? input.error : null;

  return (
    <>
      <Section title="Spending to use">
        <Row
          title="My last 12 months of spending"
          accessory={value.source === "transactions" ? "check" : <View style={styles.check} />}
          onPress={() => {
            if (value.source !== "transactions") haptic.selection();
            set({ source: "transactions" });
          }}
        />
        <Row
          title="A yearly budget I enter"
          accessory={value.source === "profile" ? "check" : <View style={styles.check} />}
          onPress={() => {
            if (value.source !== "profile") haptic.selection();
            set({ source: "profile" });
          }}
        />
      </Section>

      {value.source === "profile" ? (
        <Section
          title="Yearly budget"
          footer={
            problem ? (
              <Txt variant="footnote" color="destructive" accessibilityLiveRegion="polite">
                {problem}
              </Txt>
            ) : (
              "Dollars a year in each category. Blank rows are skipped."
            )
          }
        >
          {[
            ...value.rows.map((row, i) => {
              const name = names.get(row.category) ?? `category ${i + 1}`;
              return (
                <View key={i} style={styles.budgetRow}>
                  <View style={styles.flex}>
                    <OptionRow
                      label={`Category ${i + 1}`}
                      hideLabel
                      options={categoryOptions}
                      value={row.category}
                      onChange={(category) => {
                        setRow(i, { category });
                      }}
                    />
                  </View>
                  <TextInput
                    accessibilityLabel={`Dollars a year for ${name}`}
                    value={row.dollars}
                    onChangeText={(dollars) => {
                      setRow(i, { dollars });
                    }}
                    placeholder="$ a year"
                    placeholderTextColor={colors.tertiaryLabel}
                    selectionColor={colors.tint}
                    keyboardType="decimal-pad"
                    maxFontSizeMultiplier={2}
                    style={[TYPE.body, styles.amount, { color: colors.label }]}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${name}`}
                    hitSlop={4}
                    onPress={() => {
                      set({ rows: value.rows.filter((_, j) => j !== i) });
                    }}
                    style={styles.remove}
                  >
                    <Icon
                      name={{ ios: "minus.circle.fill", android: "remove_circle" }}
                      size={20}
                      color={colors.destructive}
                    />
                  </Pressable>
                </View>
              );
            }),
            <View key="add" style={styles.addRow}>
              <Button
                title="Add a category"
                variant="plain"
                size="small"
                icon={{ ios: "plus.circle.fill", android: "add_circle" }}
                onPress={() => {
                  set({ rows: [...value.rows, { category: "", dollars: "" }] });
                }}
              />
            </View>,
          ]}
        </Section>
      ) : null}

      <Section
        footer={`How much of each card's credits and perks you'd really use. ${
          memberOptions.length > 0 ? "Pick whose cards to use." : ""
        }`.trim()}
      >
        <OptionRow
          label="Credits you'd use"
          options={USAGE}
          value={String(value.usagePct)}
          onChange={(pct) => {
            set({ usagePct: Number(pct) });
          }}
        />
        {memberOptions.length > 0 ? (
          <OptionRow
            label="Household member"
            options={memberOptions}
            value={value.memberId ?? ""}
            onChange={(memberId) => {
              set({ memberId: memberId || null });
            }}
          />
        ) : null}
      </Section>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  check: { width: 16 },
  budgetRow: { flexDirection: "row", alignItems: "center", paddingRight: SPACE.sm },
  amount: { width: 108, textAlign: "right", paddingVertical: SPACE.md },
  remove: { width: HIT, height: HIT, alignItems: "center", justifyContent: "center" },
  addRow: { paddingHorizontal: SPACE.sm, paddingVertical: SPACE.xs },
});
