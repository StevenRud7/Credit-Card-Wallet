/**
 * Quick-add buttons (web: the Spending page's quick-add bar): saved one-tap presets, then
 * suggestions from the merchants you use most. Tap one to log it; swipe a saved one to
 * remove it.
 */
import { unwrap } from "@rp/api-client";
import { formatUsd } from "@rp/shared/format";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter, type Href } from "expo-router";
import { Alert, Pressable, StyleSheet } from "react-native";
import ReanimatedSwipeable from "react-native-gesture-handler/ReanimatedSwipeable";

import { cardRefLabel, type QuickAdd } from "@/features/spending/lib";
import { api } from "@/lib/api";
import { QUICK_ADD_KEY } from "@/lib/keys";
import { haptic } from "@/ui/haptics";
import { Icon } from "@/ui/icon";
import { Row, Section } from "@/ui/list";
import { Screen } from "@/ui/screen";
import { EmptyState, errorMessage, QueryView } from "@/ui/states";
import { Txt } from "@/ui/text";
import { useTheme } from "@/ui/theme";

function logHref(q: QuickAdd): Href {
  const params = new URLSearchParams({ merchant: q.merchant_text, category: q.category.slug });
  if (q.card) params.set("card", q.card.id);
  return `/add-spending?${params.toString()}` as Href;
}

function PresetRow({ preset }: { preset: QuickAdd }) {
  const router = useRouter();
  const client = useQueryClient();
  const { colors } = useTheme();
  const remove = useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE("/api/v1/quick-add/{preset_id}", { params: { path: { preset_id: id } } })),
    onSuccess: async () => {
      haptic.success();
      await client.invalidateQueries({ queryKey: QUICK_ADD_KEY });
    },
    onError: (e) => {
      haptic.error();
      Alert.alert("Couldn't remove it", errorMessage(e));
    },
  });
  const id = preset.id;
  const confirmRemove = () => {
    if (!id) return;
    Alert.alert(
      `Remove the ${preset.merchant_text} button?`,
      "Purchases you logged with it stay.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: () => {
            remove.mutate(id);
          },
        },
      ],
    );
  };
  const detail = preset.default_amount_cents ? formatUsd(preset.default_amount_cents) : undefined;
  const row = (
    <Row
      icon={{ ios: "bolt.fill", android: "bolt" }}
      iconColor={preset.suggested ? colors.tertiaryLabel : colors.tint}
      title={preset.merchant_text}
      subtitle={`${preset.category.name} · ${cardRefLabel(preset.card)}`}
      detail={detail}
      accessory="chevron"
      accessibilityHint="Logs a purchase with these details"
      onPress={() => {
        router.push(logHref(preset));
      }}
    />
  );
  if (!id) return row;
  return (
    <ReanimatedSwipeable
      friction={2}
      overshootRight={false}
      renderRightActions={() => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Remove ${preset.merchant_text}`}
          onPress={confirmRemove}
          style={[styles.swipe, { backgroundColor: colors.destructive }]}
        >
          <Icon name={{ ios: "trash", android: "delete" }} size={20} color="#ffffff" />
          <Txt variant="caption1" weight="600" style={styles.white}>
            Remove
          </Txt>
        </Pressable>
      )}
    >
      {row}
    </ReanimatedSwipeable>
  );
}

export function QuickAddScreen() {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: QUICK_ADD_KEY,
    queryFn: () => unwrap(api.GET("/api/v1/quick-add")),
  });
  return (
    <>
      <Stack.Screen options={{ title: "Quick-add buttons" }} />
      <Screen onRefresh={() => client.invalidateQueries({ queryKey: QUICK_ADD_KEY })}>
        <QueryView query={query}>
          {(data) => {
            const saved = data.presets.filter((p) => p.id);
            const suggested = data.presets.filter((p) => !p.id);
            if (data.presets.length === 0) {
              return (
                <EmptyState
                  icon={{ ios: "bolt", android: "bolt" }}
                  title="No quick-add buttons yet"
                  message={`When you log a purchase, turn on "Save as quick-add" for one-tap logging next time. Merchants you use often are suggested here too.`}
                />
              );
            }
            return (
              <>
                {saved.length > 0 ? (
                  <Section
                    title="Saved"
                    footer="They appear at the top of Log spending. Swipe one to remove it."
                  >
                    {saved.map((p) => (
                      <PresetRow key={p.id} preset={p} />
                    ))}
                  </Section>
                ) : null}
                {suggested.length > 0 ? (
                  <Section title="Suggested" footer="From the merchants you use most.">
                    {suggested.map((p) => (
                      <PresetRow key={`s-${p.merchant_text}`} preset={p} />
                    ))}
                  </Section>
                ) : null}
              </>
            );
          }}
        </QueryView>
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  swipe: { width: 88, alignItems: "center", justifyContent: "center", gap: 2 },
  white: { color: "#ffffff" },
});
