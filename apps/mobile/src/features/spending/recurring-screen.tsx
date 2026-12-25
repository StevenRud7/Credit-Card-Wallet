/**
 * Recurring bills (web: recurring-panel.tsx): subscriptions and bills that log themselves
 * on each charge date, with better-card advice. Add with the toolbar's +, tap a bill to
 * edit it, swipe to pause or remove.
 */
import { unwrap, type components } from "@rp/api-client";
import { formatDate, formatUsd } from "@rp/shared/format";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { Alert, Pressable, StyleSheet, View, type ColorValue } from "react-native";
import ReanimatedSwipeable from "react-native-gesture-handler/ReanimatedSwipeable";

import { cardRefLabel, FREQUENCY_LABEL, type Bill } from "@/features/spending/lib";
import { api } from "@/lib/api";
import { RECURRING_KEY, TX_KEY } from "@/lib/keys";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";
import { haptic } from "@/ui/haptics";
import { Icon, type IconName } from "@/ui/icon";
import { Row, Section } from "@/ui/list";
import { Screen } from "@/ui/screen";
import { EmptyState, errorMessage, QueryView } from "@/ui/states";
import { Txt } from "@/ui/text";
import { HIT, SPACE, useTheme } from "@/ui/theme";

function useInvalidate() {
  const client = useQueryClient();
  return async () => {
    await client.invalidateQueries({ queryKey: RECURRING_KEY });
    await client.invalidateQueries({ queryKey: TX_KEY });
  };
}

function SwipeButton({
  label,
  icon,
  color,
  onPress,
}: {
  label: string;
  icon: IconName;
  color: ColorValue;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.swipe, { backgroundColor: color }]}
    >
      <Icon name={icon} size={20} color="#ffffff" weight="semibold" />
      <Txt variant="caption1" weight="600" style={styles.white}>
        {label}
      </Txt>
    </Pressable>
  );
}

function BillRow({ bill, onEdit }: { bill: Bill; onEdit: () => void }) {
  const invalidate = useInvalidate();
  const { colors } = useTheme();
  const update = useMutation({
    mutationFn: (body: components["schemas"]["RecurringUpdate"]) =>
      unwrap(
        api.PATCH("/api/v1/recurring/{bill_id}", { params: { path: { bill_id: bill.id } }, body }),
      ),
    onSuccess: async () => {
      haptic.success();
      await invalidate();
    },
    onError: (e) => {
      haptic.error();
      Alert.alert("Couldn't update the bill", errorMessage(e));
    },
  });
  const remove = useMutation({
    mutationFn: () =>
      unwrap(api.DELETE("/api/v1/recurring/{bill_id}", { params: { path: { bill_id: bill.id } } })),
    onSuccess: async () => {
      haptic.success();
      await invalidate();
    },
    onError: (e) => {
      haptic.error();
      Alert.alert("Couldn't remove the bill", errorMessage(e));
    },
  });
  const toggle = () => {
    update.mutate({ active: !bill.active });
  };
  const confirmRemove = () => {
    Alert.alert(
      `Stop and remove ${bill.merchant_text}?`,
      "It stops logging new charges. Charges already logged stay in your spending.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Stop and remove",
          style: "destructive",
          onPress: () => {
            remove.mutate();
          },
        },
      ],
    );
  };
  const often = FREQUENCY_LABEL[bill.frequency].toLowerCase();
  return (
    <ReanimatedSwipeable
      friction={2}
      overshootLeft={false}
      overshootRight={false}
      renderLeftActions={() => (
        <SwipeButton
          label={bill.active ? "Pause" : "Resume"}
          icon={
            bill.active
              ? { ios: "pause.fill", android: "pause" }
              : { ios: "play.fill", android: "play_arrow" }
          }
          color={colors.warning}
          onPress={toggle}
        />
      )}
      renderRightActions={() => (
        <SwipeButton
          label="Remove"
          icon={{ ios: "trash", android: "delete" }}
          color={colors.destructive}
          onPress={confirmRemove}
        />
      )}
    >
      <Pressable
        onPress={onEdit}
        accessibilityRole="button"
        accessibilityLabel={`${bill.merchant_text}, ${formatUsd(bill.amount_cents)} ${often}, ${bill.active ? `next charge ${formatDate(bill.next_charge_on)}` : "paused"}, ${cardRefLabel(bill.card)}`}
        accessibilityHint="Opens the bill to edit"
        accessibilityActions={[
          { name: "toggle", label: bill.active ? "Pause" : "Resume" },
          { name: "remove", label: "Stop and remove" },
        ]}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === "toggle") toggle();
          if (e.nativeEvent.actionName === "remove") confirmRemove();
        }}
        style={({ pressed }) => [
          styles.row,
          { backgroundColor: pressed ? colors.fill : colors.surface },
          bill.active ? null : styles.paused,
        ]}
      >
        <View style={styles.rowText}>
          <Txt weight="500" numberOfLines={1}>
            {bill.merchant_text}
          </Txt>
          <Txt variant="subheadline" color="secondaryLabel" numberOfLines={2}>
            {bill.category.name} · {cardRefLabel(bill.card)}
          </Txt>
          {bill.active ? (
            <Txt variant="footnote" color="secondaryLabel">
              Next charge {formatDate(bill.next_charge_on)}
            </Txt>
          ) : (
            <Badge label="Paused" />
          )}
        </View>
        <View style={styles.rowEnd}>
          <Txt numeric weight="600">
            {formatUsd(bill.amount_cents)}
          </Txt>
          <Txt variant="footnote" color="secondaryLabel">
            {often}
          </Txt>
        </View>
      </Pressable>
    </ReanimatedSwipeable>
  );
}

function Advice({ bill }: { bill: Bill }) {
  const invalidate = useInvalidate();
  const { colors } = useTheme();
  const advice = bill.advice;
  const update = useMutation({
    mutationFn: (cardId: string) =>
      unwrap(
        api.PATCH("/api/v1/recurring/{bill_id}", {
          params: { path: { bill_id: bill.id } },
          body: { user_card_id: cardId },
        }),
      ),
    onSuccess: async () => {
      haptic.success();
      await invalidate();
    },
    onError: () => {
      haptic.error();
    },
  });
  if (!advice) return null;
  const better = advice.better_card.nickname ?? advice.better_card.name;
  return (
    <Row
      icon={{ ios: "arrow.triangle.swap", android: "swap_horiz" }}
      iconColor={colors.warning}
      title={`${bill.merchant_text}: use ${better}`}
      subtitle={`${advice.reason} About ${formatUsd(advice.yearly_gain_cents)} more a year.`}
      accessory={
        <Button
          title="Switch"
          size="small"
          variant="tinted"
          loading={update.isPending}
          accessibilityHint={`Charges ${bill.merchant_text} to ${better}`}
          onPress={() => {
            update.mutate(advice.better_card.id);
          }}
        />
      }
    />
  );
}

export function RecurringScreen() {
  const client = useQueryClient();
  const router = useRouter();
  const query = useQuery({
    queryKey: RECURRING_KEY,
    queryFn: () => unwrap(api.GET("/api/v1/recurring")),
  });
  const openNew = () => {
    router.push("/bill");
  };
  return (
    <>
      <Stack.Screen options={{ title: "Recurring bills" }} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button icon="plus" accessibilityLabel="Add a bill" onPress={openNew} />
      </Stack.Toolbar>
      <Screen disclaimer onRefresh={() => client.invalidateQueries({ queryKey: RECURRING_KEY })}>
        <QueryView query={query}>
          {(data) =>
            data.bills.length === 0 ? (
              <EmptyState
                icon={{ ios: "repeat", android: "repeat" }}
                title="No recurring bills"
                message="Subscriptions and bills log themselves on each charge date, so their rewards count without you logging them."
                action={
                  <Button
                    title="Add a bill"
                    icon={{ ios: "plus", android: "add" }}
                    onPress={openNew}
                  />
                }
              />
            ) : (
              <>
                <Section
                  title={`Your bills (${data.bills.length})`}
                  prominent
                  footer={`About ${formatUsd(data.monthly_total_cents)} a month. Swipe a bill to pause or remove it.`}
                >
                  {data.bills.map((b) => (
                    <BillRow
                      key={b.id}
                      bill={b}
                      onEdit={() => {
                        router.push(`/bill?id=${b.id}`);
                      }}
                    />
                  ))}
                </Section>
                {data.bills.some((b) => b.advice) ? (
                  <Section
                    title="Better cards for your bills"
                    prominent
                    footer="Suggestions compare your open cards using default point values."
                  >
                    {data.bills
                      .filter((b) => b.advice)
                      .map((b) => (
                        <Advice key={b.id} bill={b} />
                      ))}
                  </Section>
                ) : null}
              </>
            )
          }
        </QueryView>
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  swipe: { width: 88, alignItems: "center", justifyContent: "center", gap: 2 },
  white: { color: "#ffffff" },
  row: {
    minHeight: HIT + 16,
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.md - 2,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.md,
  },
  paused: { opacity: 0.7 },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  rowEnd: { alignItems: "flex-end", gap: 2, maxWidth: "40%" },
});
