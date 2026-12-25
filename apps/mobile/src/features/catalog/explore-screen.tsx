/**
 * Browse every verified card (web: CatalogCardsList): the native header search bar, and
 * issuer, annual fee, rewards and sort filters in the toolbar's filter menu. `?q=` and
 * `?issuer=` start it filtered.
 */
import { unwrap, type CatalogCard } from "@rp/api-client";
import { baseEarn, earnLabel, feeText, rate, topEarnLine } from "@rp/shared/card-format";
import { formatDate } from "@rp/shared/format";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useDeferredValue, useMemo, useState } from "react";
import { FlatList, StyleSheet, View } from "react-native";

import { CardArt } from "@/components/card-art";
import { api } from "@/lib/api";
import { CATALOG_KEY } from "@/lib/keys";
import { Button } from "@/ui/button";
import { Disclaimer, LastVerified } from "@/ui/disclaimer";
import { haptic } from "@/ui/haptics";
import { Row } from "@/ui/list";
import { Screen } from "@/ui/screen";
import { EmptyState, ErrorState, Loading } from "@/ui/states";
import { Txt } from "@/ui/text";
import { RADIUS, SPACE, useTheme } from "@/ui/theme";

const FEE_RANGES = {
  any: { label: "Any fee", query: {} },
  none: { label: "No annual fee", query: { max_fee_cents: 0 } },
  under100: { label: "Up to $100", query: { max_fee_cents: 10_000 } },
  "100to400": { label: "$100 to $400", query: { min_fee_cents: 10_000, max_fee_cents: 40_000 } },
  over400: { label: "Over $400", query: { min_fee_cents: 40_001 } },
} as const;
type FeeRange = keyof typeof FEE_RANGES;

const KINDS = { any: "Any rewards", cash: "Cash back", points: "Points", miles: "Miles" } as const;
type KindFilter = keyof typeof KINDS;

const SORTS = {
  issuer: "Issuer",
  name: "Name",
  fee_asc: "Lowest fee",
  fee_desc: "Highest fee",
} as const;
type Sort = keyof typeof SORTS;

/** "3x Dining" (or the everywhere rate when that's all it has). */
function topText(card: CatalogCard): string | null {
  const top = topEarnLine(card.earn, card.name);
  if (top) return `${rate(top.line.earn.multiplier, card.program.kind)} ${top.label}`;
  const base = baseEarn(card.earn);
  return base
    ? `${rate(base.multiplier, card.program.kind)} ${earnLabel(base).toLowerCase()}`
    : null;
}

function CardRow({ card, onPress }: { card: CatalogCard; onPress: () => void }) {
  const top = topText(card);
  const fee = `${feeText(card.annual_fee_cents)} a year`;
  return (
    <Row
      leading={
        <View style={styles.thumb}>
          <CardArt
            size="sm"
            name={card.name}
            issuer={card.issuer}
            network={card.network}
            color={card.color}
            annualFeeCents={card.annual_fee_cents}
          />
        </View>
      }
      title={<Txt weight="600">{card.name}</Txt>}
      subtitle={
        <View style={styles.sub}>
          <Txt variant="subheadline" color="secondaryLabel" numberOfLines={1}>
            {card.issuer} · {fee}
          </Txt>
          {top ? (
            <Txt variant="subheadline" numberOfLines={2}>
              {top}
            </Txt>
          ) : null}
          <LastVerified date={card.last_verified_on} />
        </View>
      }
      accessory="chevron"
      accessibilityLabel={`${card.name}, ${card.issuer}, ${fee}${top ? `. Top rate ${top}` : ""}. Last verified ${formatDate(card.last_verified_on)}`}
      onPress={onPress}
    />
  );
}

export function ExploreScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ q?: string; issuer?: string }>();
  const [search, setSearch] = useState(typeof params.q === "string" ? params.q : "");
  const [issuer, setIssuer] = useState(typeof params.issuer === "string" ? params.issuer : "");
  const [fee, setFee] = useState<FeeRange>("any");
  const [kind, setKind] = useState<KindFilter>("any");
  const [sort, setSort] = useState<Sort>("issuer");
  const deferred = useDeferredValue(search.trim());

  const all = useQuery({
    queryKey: [...CATALOG_KEY, "cards", {}],
    queryFn: () => unwrap(api.GET("/api/v1/catalog/cards")),
  });
  const filters = {
    ...(deferred ? { q: deferred } : {}),
    ...(issuer ? { issuer } : {}),
    ...FEE_RANGES[fee].query,
    ...(sort === "issuer" ? {} : { sort }),
  };
  const query = useQuery({
    queryKey: [...CATALOG_KEY, "cards", filters],
    queryFn: () => unwrap(api.GET("/api/v1/catalog/cards", { params: { query: filters } })),
    placeholderData: keepPreviousData,
  });
  const issuers = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of all.data?.cards ?? []) map.set(c.issuer_slug, c.issuer);
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [all.data]);
  const cards = (query.data?.cards ?? []).filter((c) => kind === "any" || c.program.kind === kind);
  const filtered = issuer !== "" || fee !== "any" || kind !== "any";
  const clear = () => {
    haptic.selection();
    setIssuer("");
    setFee("any");
    setKind("any");
  };
  const pick = <T,>(set: (v: T) => void, value: T) => {
    haptic.selection();
    set(value);
  };
  const summary = [
    issuer ? (issuers.find(([s]) => s === issuer)?.[1] ?? issuer) : null,
    fee !== "any" ? FEE_RANGES[fee].label : null,
    kind !== "any" ? KINDS[kind] : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const header = (
    <>
      <Stack.Screen options={{ title: "All cards" }} />
      <Stack.SearchBar
        placeholder="Card or issuer name"
        autoCapitalize="none"
        hideWhenScrolling={false}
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
            filtered
              ? "line.3.horizontal.decrease.circle.fill"
              : "line.3.horizontal.decrease.circle"
          }
          accessibilityLabel={filtered ? `Filters: ${summary}` : "Filter and sort"}
        >
          <Stack.Toolbar.Menu title="Issuer" icon="building.columns">
            <Stack.Toolbar.MenuAction
              isOn={issuer === ""}
              onPress={() => {
                pick(setIssuer, "");
              }}
            >
              All issuers
            </Stack.Toolbar.MenuAction>
            {issuers.map(([slug, name]) => (
              <Stack.Toolbar.MenuAction
                key={slug}
                isOn={issuer === slug}
                onPress={() => {
                  pick(setIssuer, slug);
                }}
              >
                {name}
              </Stack.Toolbar.MenuAction>
            ))}
          </Stack.Toolbar.Menu>
          <Stack.Toolbar.Menu title="Annual fee" icon="dollarsign.circle">
            {(Object.keys(FEE_RANGES) as FeeRange[]).map((key) => (
              <Stack.Toolbar.MenuAction
                key={key}
                isOn={fee === key}
                onPress={() => {
                  pick(setFee, key);
                }}
              >
                {FEE_RANGES[key].label}
              </Stack.Toolbar.MenuAction>
            ))}
          </Stack.Toolbar.Menu>
          <Stack.Toolbar.Menu title="Rewards" icon="star.circle">
            {(Object.keys(KINDS) as KindFilter[]).map((key) => (
              <Stack.Toolbar.MenuAction
                key={key}
                isOn={kind === key}
                onPress={() => {
                  pick(setKind, key);
                }}
              >
                {KINDS[key]}
              </Stack.Toolbar.MenuAction>
            ))}
          </Stack.Toolbar.Menu>
          <Stack.Toolbar.Menu title="Sort by" icon="arrow.up.arrow.down" inline>
            {(Object.keys(SORTS) as Sort[]).map((key) => (
              <Stack.Toolbar.MenuAction
                key={key}
                isOn={sort === key}
                onPress={() => {
                  pick(setSort, key);
                }}
              >
                {SORTS[key]}
              </Stack.Toolbar.MenuAction>
            ))}
          </Stack.Toolbar.Menu>
          {filtered ? (
            <Stack.Toolbar.MenuAction icon="xmark.circle" onPress={clear}>
              Clear filters
            </Stack.Toolbar.MenuAction>
          ) : null}
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
    </>
  );

  if (query.isPending) {
    return (
      <>
        {header}
        <Screen>
          <Loading label="Loading cards" />
        </Screen>
      </>
    );
  }
  if (query.isError) {
    return (
      <>
        {header}
        <Screen>
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        </Screen>
      </>
    );
  }
  return (
    <>
      {header}
      <FlatList
        data={cards}
        keyExtractor={(c) => c.slug}
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="on-drag"
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View style={styles.header}>
            <Txt
              variant="footnote"
              color="secondaryLabel"
              accessibilityLiveRegion="polite"
              style={styles.shrink}
            >
              {cards.length} {cards.length === 1 ? "card" : "cards"}
              {summary ? ` · ${summary}` : ""}
            </Txt>
            {filtered ? (
              <Button title="Clear filters" variant="plain" size="small" onPress={clear} />
            ) : null}
          </View>
        }
        renderItem={({ item, index }) => (
          <View
            style={[
              styles.item,
              { backgroundColor: colors.surface },
              index === 0 ? styles.first : null,
              index === cards.length - 1 ? styles.last : null,
            ]}
          >
            {index > 0 ? (
              <View style={[styles.separator, { backgroundColor: colors.separator }]} />
            ) : null}
            <CardRow
              card={item}
              onPress={() => {
                router.push(`/card/${item.slug}`);
              }}
            />
          </View>
        )}
        ListEmptyComponent={
          <EmptyState
            icon={{ ios: "magnifyingglass", android: "search_off" }}
            title="No cards match"
            message={
              all.data?.cards.length === 0
                ? "No verified cards yet."
                : "Try fewer words, another issuer, or any fee."
            }
            action={
              filtered ? <Button title="Clear filters" variant="tinted" onPress={clear} /> : null
            }
          />
        }
        ListFooterComponent={
          <View style={styles.footer}>
            <Txt variant="caption1" color="secondaryLabel" center>
              {query.data.disclaimer}
            </Txt>
            <Disclaimer issuer />
          </View>
        }
      />
    </>
  );
}

const styles = StyleSheet.create({
  shrink: { flexShrink: 1 },
  list: { paddingHorizontal: SPACE.lg, paddingTop: SPACE.sm, paddingBottom: SPACE.section * 2 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.sm,
    minHeight: 32,
    paddingHorizontal: SPACE.xs,
    paddingBottom: SPACE.sm,
  },
  item: { overflow: "hidden" },
  first: { borderTopLeftRadius: RADIUS.section, borderTopRightRadius: RADIUS.section },
  last: { borderBottomLeftRadius: RADIUS.section, borderBottomRightRadius: RADIUS.section },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: SPACE.lg },
  thumb: { width: 56 },
  sub: { gap: 3, marginTop: 2 },
  footer: { gap: SPACE.sm, paddingTop: SPACE.xl },
});
