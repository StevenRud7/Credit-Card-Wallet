/**
 * Notices inbox: reminders and changes to cards you hold, newest first. Unread ones have a
 * dot; tapping one marks it read and opens where you act on it. "Mark all read" sits in
 * the toolbar while anything is unread.
 */
import { formatDate } from "@rp/shared/format";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { FlatList, RefreshControl, StyleSheet, View } from "react-native";

import { GroupedCell } from "@/features/settings/grouped-cell";
import {
  noticeHref,
  noticeTitle,
  useMarkRead,
  useNotices,
  type Notice,
} from "@/features/settings/notices";
import { toAppHref } from "@/lib/links";
import { haptic } from "@/ui/haptics";
import { Icon, type IconName } from "@/ui/icon";
import { Row } from "@/ui/list";
import { EmptyState, ErrorState, Loading } from "@/ui/states";
import { Txt } from "@/ui/text";
import { SPACE, useTheme } from "@/ui/theme";

const ICONS: Record<Notice["kind"], IconName> = {
  card_data_change: { ios: "arrow.triangle.2.circlepath", android: "sync" },
  signup_bonus_deadline: { ios: "gift", android: "redeem" },
  credit_reset: { ios: "creditcard", android: "credit_card" },
  annual_fee_upcoming: { ios: "calendar.badge.exclamationmark", android: "event" },
  rotating_activation: { ios: "arrow.2.circlepath.circle", android: "autorenew" },
};

function when(n: Notice): string {
  if (n.due_on) return `Due ${formatDate(n.due_on)}`;
  if (n.changed_on) return `Changed ${formatDate(n.changed_on)}`;
  return formatDate(n.created_at.slice(0, 10));
}

function NoticeRow({ notice, onOpen }: { notice: Notice; onOpen: () => void }) {
  const { colors } = useTheme();
  const unread = notice.read_at === null;
  const title = noticeTitle(notice);
  return (
    <Row
      leading={
        <View style={styles.leading}>
          <View style={[styles.dot, { backgroundColor: unread ? colors.tint : "transparent" }]} />
          <Icon name={ICONS[notice.kind]} size={20} color={colors.tint} />
        </View>
      }
      title={
        <Txt weight={unread ? "600" : "400"} numberOfLines={2}>
          {title}
        </Txt>
      }
      subtitle={
        <View style={styles.subtitle}>
          <Txt variant="subheadline" color="secondaryLabel">
            {notice.summary}
          </Txt>
          <Txt variant="footnote" color="tertiaryLabel">
            {when(notice)}
          </Txt>
        </View>
      }
      accessory={noticeHref(notice) ? "chevron" : undefined}
      accessibilityLabel={`${unread ? "Unread. " : ""}${title}. ${notice.summary}. ${when(notice)}`}
      onPress={onOpen}
    />
  );
}

export function NoticesScreen() {
  const router = useRouter();
  const notices = useNotices();
  const markRead = useMarkRead();
  const [refreshing, setRefreshing] = useState(false);
  const unread = notices.data?.unread_count ?? 0;
  const items = notices.data?.notices ?? [];

  const open = (n: Notice) => {
    haptic.selection();
    if (n.read_at === null) markRead.mutate(n.id);
    const href = noticeHref(n);
    // navigate (not push): it closes Settings and opens the card in the tabs.
    if (href) router.navigate(toAppHref(href));
  };

  return (
    <>
      <Stack.Screen options={{ title: "Notices" }} />
      {unread > 0 ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            accessibilityLabel="Mark all as read"
            onPress={() => {
              haptic.success();
              markRead.mutate(null);
            }}
          >
            Read All
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
      ) : null}
      {notices.isPending ? (
        <Loading label="Loading your notices" />
      ) : notices.isError ? (
        <ErrorState error={notices.error} onRetry={() => void notices.refetch()} />
      ) : (
        <FlatList
          contentInsetAdjustmentBehavior="automatic"
          data={items}
          keyExtractor={(n) => n.id}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void notices.refetch().finally(() => {
                  setRefreshing(false);
                });
              }}
            />
          }
          ListHeaderComponent={
            items.length > 0 ? (
              <Txt variant="footnote" color="secondaryLabel" style={styles.header}>
                {unread > 0 ? `${unread} unread` : "All caught up"}
              </Txt>
            ) : undefined
          }
          ListEmptyComponent={
            <EmptyState
              icon={{ ios: "tray", android: "inbox" }}
              title="No notices yet"
              message="Reminders about bonus deadlines, credits, fees and rotating categories show up here, along with changes to cards you hold."
            />
          }
          renderItem={({ item, index }) => (
            <GroupedCell index={index} count={items.length}>
              <NoticeRow
                notice={item}
                onOpen={() => {
                  open(item);
                }}
              />
            </GroupedCell>
          )}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  list: { paddingTop: SPACE.sm, paddingBottom: SPACE.section * 2 },
  header: { paddingHorizontal: SPACE.xxl, paddingBottom: SPACE.sm },
  leading: { flexDirection: "row", alignItems: "center", gap: SPACE.xs },
  dot: { width: 8, height: 8, borderRadius: 4 },
  subtitle: { gap: 2 },
});
