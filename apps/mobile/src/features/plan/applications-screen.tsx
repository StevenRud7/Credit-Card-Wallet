/**
 * Applications you logged (the web's Applications panel): issuer rules such as 5/24 count
 * them. Add opens a sheet; swipe a row left to delete it, after a confirmation.
 */
import { unwrap, type components } from "@rp/api-client";
import { formatDate } from "@rp/shared/format";
import { PLANNER_KEY } from "@rp/shared/planner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useRef } from "react";
import { Alert, FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import Swipeable, { type SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";

import { planHref, useApplications, useHouseholdMembers } from "@/features/plan/data";
import { api } from "@/lib/api";
import { Badge, type Tone } from "@/ui/badge";
import { Button } from "@/ui/button";
import { Disclaimer } from "@/ui/disclaimer";
import { haptic } from "@/ui/haptics";
import { Icon } from "@/ui/icon";
import { Row } from "@/ui/list";
import { EmptyState, ErrorState, Loading } from "@/ui/states";
import { Txt } from "@/ui/text";
import { RADIUS, SPACE, useTheme } from "@/ui/theme";

type Application = components["schemas"]["ApplicationOut"];

const RESULT: Record<Application["result"], { label: string; tone: Tone }> = {
  approved: { label: "Approved", tone: "success" },
  pending: { label: "Pending", tone: "warning" },
  denied: { label: "Denied", tone: "neutral" },
};

function cardName(a: Application): string {
  return a.card?.name ?? a.card_text ?? "A card";
}

function ApplicationRow({
  app,
  showMember,
  first,
  last,
  onDelete,
}: {
  app: Application;
  showMember: boolean;
  first: boolean;
  last: boolean;
  onDelete: (app: Application, close: () => void) => void;
}) {
  const { colors } = useTheme();
  const swipe = useRef<SwipeableMethods>(null);
  const close = () => {
    swipe.current?.close();
  };
  const result = RESULT[app.result];
  const subtitle = [
    `Applied ${formatDate(app.applied_on)}`,
    showMember ? app.member.name : null,
    app.bonus_received_on ? `bonus ${formatDate(app.bonus_received_on)}` : null,
  ]
    .filter((p): p is string => p !== null)
    .join(" · ");
  return (
    <Swipeable
      ref={swipe}
      friction={2}
      rightThreshold={40}
      overshootRight={false}
      containerStyle={[
        styles.clip,
        { backgroundColor: colors.destructive },
        first ? styles.first : null,
        last ? styles.last : null,
      ]}
      renderRightActions={() => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Delete ${cardName(app)}`}
          onPress={() => {
            onDelete(app, close);
          }}
          style={[styles.action, { backgroundColor: colors.destructive }]}
        >
          <Icon name={{ ios: "trash.fill", android: "delete" }} size={18} color="#ffffff" />
          <Txt variant="footnote" weight="600" style={styles.actionText}>
            Delete
          </Txt>
        </Pressable>
      )}
    >
      <View
        accessible
        accessibilityLabel={`${cardName(app)}. ${result.label}. ${subtitle}.`}
        accessibilityActions={[{ name: "delete", label: "Delete" }]}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === "delete") onDelete(app, close);
        }}
        style={{ backgroundColor: colors.surface }}
      >
        <Row
          title={cardName(app)}
          subtitle={subtitle}
          detail={<Badge label={result.label} tone={result.tone} />}
        />
      </View>
    </Swipeable>
  );
}

function Separator() {
  const { colors } = useTheme();
  return (
    <View style={{ backgroundColor: colors.surface }}>
      <View style={[styles.separator, { backgroundColor: colors.separator }]} />
    </View>
  );
}

export function ApplicationsScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ member?: string }>();
  const memberId = typeof params.member === "string" ? params.member : "";
  const apps = useApplications(memberId);
  const household = (useHouseholdMembers().data?.members.length ?? 0) > 1;
  const remove = useMutation({
    mutationFn: (id: string) =>
      unwrap(
        api.DELETE("/api/v1/planner/applications/{application_id}", {
          params: { path: { application_id: id } },
        }),
      ),
    onSuccess: async () => {
      haptic.success();
      await queryClient.invalidateQueries({ queryKey: PLANNER_KEY });
    },
    onError: (error) => {
      haptic.error();
      Alert.alert("Couldn't delete it", error.message);
    },
  });
  const confirmDelete = (app: Application, close: () => void) => {
    Alert.alert(
      `Delete ${cardName(app)}?`,
      `Applied ${formatDate(app.applied_on)}. The plan and issuer rules will stop counting it.`,
      [
        { text: "Cancel", style: "cancel", onPress: close },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            remove.mutate(app.id);
          },
        },
      ],
    );
  };
  const add = () => {
    router.push(planHref.addApplication(memberId));
  };

  const header = (
    <>
      <Stack.Screen options={{ title: "Applications" }} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button icon="plus" accessibilityLabel="Add an application" onPress={add} />
      </Stack.Toolbar>
    </>
  );

  if (apps.isPending || apps.isError) {
    return (
      <>
        {header}
        <FlatList
          data={[]}
          renderItem={() => null}
          contentInsetAdjustmentBehavior="automatic"
          ListEmptyComponent={
            apps.isPending ? (
              <Loading label="Loading applications" />
            ) : (
              <ErrorState error={apps.error} onRetry={() => void apps.refetch()} />
            )
          }
        />
      </>
    );
  }
  const list = apps.data.applications;
  return (
    <>
      {header}
      <FlatList
        data={list}
        keyExtractor={(a) => a.id}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={apps.isRefetching}
            onRefresh={() => {
              void apps.refetch();
            }}
          />
        }
        ListHeaderComponent={
          list.length > 0 ? (
            <Txt variant="footnote" color="secondaryLabel" style={styles.note}>
              Issuer rules like 5/24 count these. Cards in your wallet already count by their open
              date. Swipe left on one to delete it.
            </Txt>
          ) : undefined
        }
        ItemSeparatorComponent={Separator}
        renderItem={({ item, index }) => (
          <ApplicationRow
            app={item}
            showMember={household}
            first={index === 0}
            last={index === list.length - 1}
            onDelete={confirmDelete}
          />
        )}
        ListEmptyComponent={
          <EmptyState
            icon={{ ios: "doc.text", android: "description" }}
            title="No applications yet"
            message="Log cards you applied for recently. Issuer rules like 5/24 count them; cards in your wallet already count by their open date."
            action={
              <Button
                title="Add an application"
                variant="tinted"
                icon={{ ios: "plus", android: "add" }}
                onPress={add}
              />
            }
          />
        }
        ListFooterComponent={
          <View style={styles.footer}>
            <Disclaimer />
          </View>
        }
      />
    </>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: SPACE.lg, paddingTop: SPACE.sm, paddingBottom: SPACE.section * 2 },
  note: { paddingHorizontal: SPACE.lg, paddingBottom: SPACE.sm },
  clip: { overflow: "hidden" },
  first: { borderTopLeftRadius: RADIUS.section, borderTopRightRadius: RADIUS.section },
  last: { borderBottomLeftRadius: RADIUS.section, borderBottomRightRadius: RADIUS.section },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: SPACE.lg },
  action: { width: 88, alignItems: "center", justifyContent: "center", gap: 2 },
  actionText: { color: "#ffffff" },
  footer: { paddingTop: SPACE.xxl },
});
