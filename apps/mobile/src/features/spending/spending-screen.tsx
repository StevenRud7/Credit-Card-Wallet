/**
 * Spending: everything you've logged, newest first, grouped by month (web: the Spending
 * page's History tab, transactions-list.tsx). Native patterns: the header search bar
 * filters by merchant; the toolbar has a filter menu, a more menu (recurring bills,
 * quick-add buttons) and Add; swipe left to delete, swipe right to report how a purchase
 * coded; tap to edit. Filters live in the URL (`?card=`, `?category=`, `?member=`).
 */
import { unwrap, type paths } from "@rp/api-client";
import { formatDate, formatUsd } from "@rp/shared/format";
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import {
  Alert,
  Pressable,
  RefreshControl,
  SectionList,
  StyleSheet,
  View,
  type AccessibilityActionEvent,
} from "react-native";
import ReanimatedSwipeable from "react-native-gesture-handler/ReanimatedSwipeable";

import { CardArt } from "@/components/card-art";
import { useDebouncedValue } from "@/features/plan/use-debounced-value";
import { reportHref } from "@/features/search/report-coding-screen";
import { ActionChip } from "@/features/spending/form";
import {
  cardRefLabel,
  monthSections,
  shortDate,
  walletCardLabel,
  type MonthSection,
  type Tx,
  type WalletCard,
} from "@/features/spending/lib";
import { useCategories, useHouseholdMembers, useWallet } from "@/features/spending/queries";
import { api } from "@/lib/api";
import { TX_KEY } from "@/lib/keys";
import { Button } from "@/ui/button";
import { Disclaimer } from "@/ui/disclaimer";
import { haptic } from "@/ui/haptics";
import { Icon } from "@/ui/icon";
import { EmptyState, ErrorState, Loading } from "@/ui/states";
import { Txt } from "@/ui/text";
import { HIT, RADIUS, SPACE, useTheme } from "@/ui/theme";

type TxFilters = NonNullable<paths["/api/v1/transactions"]["get"]["parameters"]["query"]>;
type Params = Partial<Record<"card" | "category" | "member", string>>;

const PAGE = 50;

function SwipeAction({
  label,
  icon,
  color,
  onPress,
}: {
  label: string;
  icon: Parameters<typeof Icon>[0]["name"];
  color: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.swipeAction, { backgroundColor: color }]}
    >
      <Icon name={icon} size={20} color="#ffffff" weight="semibold" />
      <Txt variant="caption1" weight="600" style={styles.swipeText}>
        {label}
      </Txt>
    </Pressable>
  );
}

function Thumb({ card }: { card: WalletCard | undefined }) {
  const { colors } = useTheme();
  if (!card) {
    return (
      <View style={[styles.thumb, styles.unknownThumb, { backgroundColor: colors.fill }]}>
        <Icon
          name={{ ios: "questionmark", android: "question_mark" }}
          size={14}
          color={colors.secondaryLabel}
        />
      </View>
    );
  }
  return (
    <View style={styles.thumb}>
      <CardArt
        size="sm"
        name={card.card.name}
        issuer={card.card.issuer}
        network={card.card.network}
        color={card.card.color}
        annualFeeCents={card.card.annual_fee_cents}
      />
    </View>
  );
}

function TxRow({
  tx,
  card,
  first,
  last,
  onEdit,
  onDelete,
  onReport,
}: {
  tx: Tx;
  card: WalletCard | undefined;
  first: boolean;
  last: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onReport: (() => void) | null;
}) {
  const { colors } = useTheme();
  const refund = tx.kind === "refund";
  const amount = `${refund ? "−" : ""}${formatUsd(tx.amount_cents)}`;
  const cardName = cardRefLabel(tx.card);
  const tags = [
    refund ? "Refund" : null,
    tx.source === "quick_add" ? "Quick add" : null,
    tx.source === "recurring" ? "Recurring" : null,
    tx.via_portal ? "Portal" : null,
  ].filter((t): t is string => t !== null);
  const actions = [
    { name: "delete", label: "Delete" },
    ...(onReport ? [{ name: "report", label: "Report how this coded" }] : []),
  ];
  return (
    <View
      style={[
        styles.rowWrap,
        { backgroundColor: colors.surface },
        first ? styles.first : null,
        last ? styles.last : null,
      ]}
    >
      <ReanimatedSwipeable
        friction={2}
        rightThreshold={40}
        overshootRight={false}
        overshootLeft={false}
        renderRightActions={() => (
          <SwipeAction
            label="Delete"
            icon={{ ios: "trash", android: "delete" }}
            color="#ff3b30"
            onPress={onDelete}
          />
        )}
        renderLeftActions={
          onReport
            ? () => (
                <SwipeAction
                  label="Report"
                  icon={{ ios: "flag", android: "flag" }}
                  color={colors.tint}
                  onPress={onReport}
                />
              )
            : undefined
        }
      >
        <Pressable
          onPress={onEdit}
          accessibilityRole="button"
          accessibilityLabel={`${tx.merchant_text}, ${amount}${refund ? " refund" : ""}, ${formatDate(tx.occurred_on)}, ${tx.category.name}, ${cardName}`}
          accessibilityHint="Opens the purchase to edit"
          accessibilityActions={actions}
          onAccessibilityAction={(e: AccessibilityActionEvent) => {
            if (e.nativeEvent.actionName === "delete") onDelete();
            if (e.nativeEvent.actionName === "report") onReport?.();
          }}
          style={({ pressed }) => [
            styles.row,
            { backgroundColor: pressed ? colors.fill : colors.surface },
          ]}
        >
          <Thumb card={card} />
          <View style={styles.rowText}>
            <Txt numberOfLines={1} weight="500">
              {tx.merchant_text}
            </Txt>
            <Txt variant="subheadline" color="secondaryLabel" numberOfLines={1}>
              {tx.category.name}
              {tx.category_source === "user" ? " (your choice)" : ""} · {cardName}
            </Txt>
            {tx.note ? (
              <Txt variant="footnote" color="tertiaryLabel" numberOfLines={1}>
                {tx.note}
              </Txt>
            ) : null}
          </View>
          <View style={styles.rowEnd}>
            <Txt numeric weight="600" color={refund ? "success" : "label"}>
              {amount}
            </Txt>
            <Txt variant="footnote" color="secondaryLabel" numeric>
              {tags.length > 0 ? `${tags.join(" · ")} · ` : ""}
              {shortDate(tx.occurred_on)}
            </Txt>
          </View>
        </Pressable>
      </ReanimatedSwipeable>
    </View>
  );
}

export function SpendingScreen() {
  const router = useRouter();
  const client = useQueryClient();
  const { colors } = useTheme();
  const params = useLocalSearchParams<Params>();
  const [search, setSearch] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const q = useDebouncedValue(search.trim(), 300);
  const wallet = useWallet();
  const categories = useCategories();
  const members = useHouseholdMembers().data?.members ?? [];
  const cards = wallet.data?.cards ?? [];
  const byId = new Map(cards.map((c) => [c.id, c]));

  const filters: TxFilters = {
    ...(params.card ? { user_card_id: params.card } : {}),
    ...(params.category ? { category: params.category } : {}),
    ...(q ? { q } : {}),
  };
  const list = useInfiniteQuery({
    queryKey: [...TX_KEY, "list", filters],
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET("/api/v1/transactions", {
          params: { query: { ...filters, limit: PAGE, offset: pageParam } },
        }),
      ),
    initialPageParam: 0,
    getNextPageParam: (last, all) => {
      const loaded = all.reduce((n, p) => n + p.transactions.length, 0);
      return loaded < last.total_count && last.transactions.length > 0 ? loaded : undefined;
    },
    placeholderData: keepPreviousData,
  });

  const remove = useMutation({
    mutationFn: (id: string) =>
      unwrap(
        api.DELETE("/api/v1/transactions/{transaction_id}", {
          params: { path: { transaction_id: id } },
        }),
      ),
    onSuccess: async () => {
      haptic.success();
      await client.invalidateQueries({ queryKey: TX_KEY });
    },
    onError: (error) => {
      haptic.error();
      Alert.alert("Couldn't delete", error.message);
    },
  });

  // The API filters by card, not by member: the member filter keeps that member's cards.
  const memberCardIds = params.member
    ? new Set(cards.filter((c) => c.member.id === params.member).map((c) => c.id))
    : null;
  const all = list.data?.pages.flatMap((p) => p.transactions) ?? [];
  const txs = memberCardIds
    ? all.filter((t) => t.card !== null && memberCardIds.has(t.card.id))
    : all;
  const sections = monthSections(txs);
  const firstPage = list.data?.pages[0];
  const filtering = [params.card, params.category, params.member].some(Boolean);
  const household = members.length > 1;
  const categoryName = (categories.data ?? []).find((c) => c.slug === params.category)?.name;
  const filterCard = params.card ? byId.get(params.card) : undefined;
  const filterMember = members.find((m) => m.id === params.member);

  const clearFilters = () => {
    haptic.selection();
    router.setParams({ card: undefined, category: undefined, member: undefined });
  };
  const setFilter = (patch: Params) => {
    haptic.selection();
    router.setParams(patch);
  };
  const confirmDelete = (tx: Tx) => {
    Alert.alert(
      `Delete ${tx.merchant_text}?`,
      `${formatUsd(tx.amount_cents)} on ${formatDate(tx.occurred_on)}. This removes the purchase and what it earned.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            remove.mutate(tx.id);
          },
        },
      ],
    );
  };

  const toolbar = (
    <>
      <Stack.SearchBar
        placeholder="Search merchants"
        autoCapitalize="none"
        hideWhenScrolling
        onChangeText={(e) => {
          setSearch(e.nativeEvent.text);
        }}
        onCancelButtonPress={() => {
          setSearch("");
        }}
      />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu
          icon={
            filtering
              ? "line.3.horizontal.decrease.circle.fill"
              : "line.3.horizontal.decrease.circle"
          }
          accessibilityLabel="Filter"
          accessibilityHint={filtering ? "Filters are on" : undefined}
          title="Filter"
          tintColor={filtering ? colors.tint : undefined}
        >
          <Stack.Toolbar.Menu title="Card" icon="creditcard">
            <Stack.Toolbar.MenuAction
              isOn={!params.card}
              onPress={() => {
                setFilter({ card: undefined });
              }}
            >
              All cards
            </Stack.Toolbar.MenuAction>
            {cards.map((c) => (
              <Stack.Toolbar.MenuAction
                key={c.id}
                isOn={params.card === c.id}
                onPress={() => {
                  setFilter({ card: c.id });
                }}
              >
                {walletCardLabel(c)}
              </Stack.Toolbar.MenuAction>
            ))}
          </Stack.Toolbar.Menu>
          <Stack.Toolbar.Menu title="Category" icon="tag">
            <Stack.Toolbar.MenuAction
              isOn={!params.category}
              onPress={() => {
                setFilter({ category: undefined });
              }}
            >
              All categories
            </Stack.Toolbar.MenuAction>
            {(categories.data ?? []).map((c) => (
              <Stack.Toolbar.MenuAction
                key={c.slug}
                isOn={params.category === c.slug}
                onPress={() => {
                  setFilter({ category: c.slug });
                }}
              >
                {c.name}
              </Stack.Toolbar.MenuAction>
            ))}
          </Stack.Toolbar.Menu>
          {household ? (
            <Stack.Toolbar.Menu title="Household member" icon="person.2">
              <Stack.Toolbar.MenuAction
                isOn={!params.member}
                onPress={() => {
                  setFilter({ member: undefined });
                }}
              >
                Everyone
              </Stack.Toolbar.MenuAction>
              {members.map((m) => (
                <Stack.Toolbar.MenuAction
                  key={m.id}
                  isOn={params.member === m.id}
                  onPress={() => {
                    setFilter({ member: m.id });
                  }}
                >
                  {`${m.name}${m.is_primary ? " (you)" : ""}`}
                </Stack.Toolbar.MenuAction>
              ))}
            </Stack.Toolbar.Menu>
          ) : null}
          {filtering ? (
            <Stack.Toolbar.MenuAction icon="xmark.circle" onPress={clearFilters}>
              Clear filters
            </Stack.Toolbar.MenuAction>
          ) : null}
        </Stack.Toolbar.Menu>
        <Stack.Toolbar.Menu icon="ellipsis" accessibilityLabel="More" title="More">
          <Stack.Toolbar.MenuAction
            icon="repeat"
            onPress={() => {
              router.push("/recurring");
            }}
          >
            Recurring bills
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction
            icon="bolt"
            onPress={() => {
              router.push("/quick-add");
            }}
          >
            Quick-add buttons
          </Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
        <Stack.Toolbar.Button
          icon="plus"
          accessibilityLabel="Log spending"
          onPress={() => {
            router.push("/add-spending");
          }}
        />
      </Stack.Toolbar>
    </>
  );

  const header = (
    <View style={styles.header}>
      {filtering ? (
        <View style={styles.filters} accessibilityLabel="Active filters">
          {filterCard ? (
            <ActionChip
              selected
              label={filterCard.nickname ?? filterCard.card.name}
              accessibilityLabel={`Card: ${walletCardLabel(filterCard)}. Remove filter`}
              icon={
                <Icon
                  name={{ ios: "xmark", android: "close" }}
                  size={11}
                  color={colors.onTint}
                  weight="bold"
                />
              }
              onPress={() => {
                setFilter({ card: undefined });
              }}
            />
          ) : null}
          {params.category ? (
            <ActionChip
              selected
              label={categoryName ?? params.category}
              accessibilityLabel={`Category: ${categoryName ?? params.category}. Remove filter`}
              icon={
                <Icon
                  name={{ ios: "xmark", android: "close" }}
                  size={11}
                  color={colors.onTint}
                  weight="bold"
                />
              }
              onPress={() => {
                setFilter({ category: undefined });
              }}
            />
          ) : null}
          {filterMember ? (
            <ActionChip
              selected
              label={filterMember.name}
              accessibilityLabel={`Member: ${filterMember.name}. Remove filter`}
              icon={
                <Icon
                  name={{ ios: "xmark", android: "close" }}
                  size={11}
                  color={colors.onTint}
                  weight="bold"
                />
              }
              onPress={() => {
                setFilter({ member: undefined });
              }}
            />
          ) : null}
          <Button title="Clear" variant="plain" size="small" onPress={clearFilters} />
        </View>
      ) : null}
      {firstPage && txs.length > 0 ? (
        <Txt variant="footnote" color="secondaryLabel" accessibilityLiveRegion="polite">
          {memberCardIds
            ? `${txs.length} shown for ${filterMember?.name ?? "this member"}`
            : `${firstPage.total_count} ${firstPage.total_count === 1 ? "transaction" : "transactions"} · ${formatUsd(firstPage.purchases_cents)} spent${firstPage.refunds_cents > 0 ? ` · ${formatUsd(firstPage.refunds_cents)} refunded` : ""}`}
        </Txt>
      ) : null}
    </View>
  );

  const empty = list.isPending ? (
    <Loading label="Loading your spending" />
  ) : list.isError ? (
    <ErrorState
      error={list.error}
      onRetry={() => {
        void list.refetch();
      }}
    />
  ) : filtering || q ? (
    <EmptyState
      icon={{ ios: "line.3.horizontal.decrease.circle", android: "filter_list" }}
      title="Nothing matches"
      message={q ? `No purchases at "${q}" with these filters.` : "Try another card or category."}
      action={
        filtering ? <Button title="Clear filters" variant="tinted" onPress={clearFilters} /> : null
      }
    />
  ) : (
    <EmptyState
      icon={{ ios: "list.bullet.rectangle", android: "receipt_long" }}
      title="No spending yet"
      message="Every purchase you log shows up here, with what it earned. Log one by hand or set up a recurring bill."
      action={
        <Button
          title="Log spending"
          icon={{ ios: "plus", android: "add" }}
          onPress={() => {
            router.push("/add-spending");
          }}
        />
      }
    />
  );

  return (
    <>
      {toolbar}
      <SectionList<Tx, MonthSection>
        sections={sections}
        keyExtractor={(t) => t.id}
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="on-drag"
        stickySectionHeadersEnabled={false}
        contentContainerStyle={styles.content}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        renderSectionHeader={({ section }) => (
          <View style={styles.sectionHeader}>
            <Txt
              accessibilityRole="header"
              variant="title3"
              weight="700"
              style={styles.headerTitle}
            >
              {section.title}
            </Txt>
            <Txt
              variant="subheadline"
              color="secondaryLabel"
              numeric
              accessibilityLabel={`${formatUsd(section.netCents)} net`}
            >
              {formatUsd(section.netCents)}
            </Txt>
          </View>
        )}
        renderSectionFooter={() => <View style={styles.sectionGap} />}
        ItemSeparatorComponent={() => (
          <View style={[styles.separatorWrap, { backgroundColor: colors.surface }]}>
            <View style={[styles.separator, { backgroundColor: colors.separator }]} />
          </View>
        )}
        renderItem={({ item, index, section }) => (
          <TxRow
            tx={item}
            card={item.card ? byId.get(item.card.id) : undefined}
            first={index === 0}
            last={index === section.data.length - 1}
            onEdit={() => {
              router.push(`/add-spending?id=${item.id}`);
            }}
            onDelete={() => {
              confirmDelete(item);
            }}
            onReport={
              item.merchant && item.card && item.kind !== "refund"
                ? () => {
                    if (item.merchant) {
                      router.push(
                        reportHref("/report-purchase", item.merchant, {
                          card: item.card?.id,
                          on: item.occurred_on,
                        }),
                      );
                    }
                  }
                : null
            }
          />
        )}
        onEndReachedThreshold={0.5}
        onEndReached={() => {
          if (list.hasNextPage && !list.isFetchingNextPage) void list.fetchNextPage();
        }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void client.invalidateQueries({ queryKey: TX_KEY }).finally(() => {
                setRefreshing(false);
              });
            }}
          />
        }
        ListFooterComponent={
          <View style={styles.footer}>
            {list.isFetchingNextPage ? <Loading label="Loading more" /> : null}
            {list.isFetchNextPageError ? (
              <Button
                title="Couldn't load more. Try again"
                variant="plain"
                onPress={() => {
                  void list.fetchNextPage();
                }}
              />
            ) : null}
            <View style={styles.hint}>
              <Icon
                name={{ ios: "tray.and.arrow.down", android: "upload_file" }}
                size={15}
                color={colors.secondaryLabel}
              />
              <Txt variant="footnote" color="secondaryLabel" style={styles.flex}>
                Import a CSV on the website: statement exports from your issuer, checked before
                they&apos;re added.
              </Txt>
            </View>
            <Disclaimer />
          </View>
        }
      />
    </>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: SPACE.section * 2, paddingTop: SPACE.sm },
  header: { paddingHorizontal: SPACE.xl, gap: SPACE.md, paddingBottom: SPACE.md },
  filters: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm, alignItems: "center" },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: SPACE.md,
    paddingHorizontal: SPACE.xl,
    paddingBottom: SPACE.sm,
    paddingTop: SPACE.sm,
  },
  sectionGap: { height: SPACE.xl },
  rowWrap: { marginHorizontal: SPACE.lg, overflow: "hidden" },
  first: {
    borderTopLeftRadius: RADIUS.section,
    borderTopRightRadius: RADIUS.section,
    borderCurve: "continuous",
  },
  last: {
    borderBottomLeftRadius: RADIUS.section,
    borderBottomRightRadius: RADIUS.section,
    borderCurve: "continuous",
  },
  row: {
    minHeight: HIT + 16,
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.md - 2,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.md,
  },
  thumb: { width: 44 },
  unknownThumb: {
    height: 28,
    borderRadius: 4.4,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: { flexShrink: 1 },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  rowEnd: { alignItems: "flex-end", gap: 2, maxWidth: "40%" },
  separatorWrap: { marginHorizontal: SPACE.lg },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: SPACE.lg + 44 + SPACE.md },
  swipeAction: {
    width: 84,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  swipeText: { color: "#ffffff" },
  footer: { paddingHorizontal: SPACE.xl, gap: SPACE.lg, paddingTop: SPACE.sm },
  hint: { flexDirection: "row", gap: SPACE.sm, alignItems: "flex-start" },
  flex: { flex: 1 },
});
