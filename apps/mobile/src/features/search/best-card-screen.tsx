/**
 * Best card, the search tab (web: coverage page's "Which card for…?" and best-card-lookup).
 * Type a store or a category in the native search bar: we match it against the merchant
 * catalog and your categories, then rank your cards for the best match (caps used,
 * activations and picks count). With an empty search it shows your coverage overview.
 *
 * Deep link: `/search?q=Costco` prefills the search and runs it (the "Which card for…?"
 * Apple Shortcut). A category name works too (`?q=Dining`).
 */
import { formatDate, formatUsd, parseDollarsToCents } from "@rp/shared/format";
import { useQueryClient } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import type { SearchBarCommands } from "react-native-screens";

import { CardArt } from "@/components/card-art";
import { CoverageOverview } from "@/features/search/coverage-overview";
import { SwitchRow } from "@/features/plan/controls";
import { useDebouncedValue } from "@/features/plan/use-debounced-value";
import { ActionChip } from "@/features/spending/form";
import type { WalletCard } from "@/features/spending/lib";
import {
  useBestCard,
  useCategories,
  useHouseholdMembers,
  useMerchantSearch,
  useWallet,
} from "@/features/spending/queries";
import type { components } from "@rp/api-client";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { haptic } from "@/ui/haptics";
import { Row, Section } from "@/ui/list";
import { Screen } from "@/ui/screen";
import { Segmented } from "@/ui/segmented";
import { EmptyState, ErrorState, Loading } from "@/ui/states";
import { Txt } from "@/ui/text";
import { RADIUS, SPACE, useTheme } from "@/ui/theme";

type Ranking = components["schemas"]["BestCardRanking"];
type Category = components["schemas"]["CategoryInfo"];

export interface Target {
  merchant: string | null;
  merchantName: string;
  category: string | null;
  label: string;
}

const QUICK: Target[] = [
  { label: "Dining", merchant: null, merchantName: "", category: "dining" },
  { label: "Groceries", merchant: null, merchantName: "", category: "groceries" },
  { label: "Gas", merchant: null, merchantName: "", category: "gas" },
  { label: "Travel", merchant: null, merchantName: "", category: "travel_general" },
  { label: "Costco", merchant: "costco", merchantName: "Costco", category: null },
  { label: "Amazon", merchant: "amazon", merchantName: "Amazon", category: null },
];

const norm = (s: string) => s.trim().toLowerCase();

/** Categories whose name matches the search, exact and prefix matches first. */
export function matchCategories(
  categories: readonly Category[],
  text: string,
  most = 4,
): Category[] {
  const q = norm(text);
  if (q.length < 2) return [];
  const score = (c: Category) => {
    const n = norm(c.name);
    return n === q ? 0 : n.startsWith(q) ? 1 : n.includes(q) ? 2 : 3;
  };
  return categories
    .filter((c) => score(c) < 3)
    .sort((a, b) => score(a) - score(b))
    .slice(0, most);
}

/** Caps left, activation and picks, then the program (the engine's own reasons). */
function reasonText(r: Ranking): string {
  return [...r.reasons, r.program].join(" · ");
}

function Art({ card, ranking }: { card: WalletCard | undefined; ranking: Ranking }) {
  return (
    <CardArt
      size="sm"
      name={card?.card.name ?? ranking.card.name}
      issuer={card?.card.issuer ?? ""}
      network={card?.card.network ?? ""}
      color={ranking.card.color}
      annualFeeCents={card?.card.annual_fee_cents}
    />
  );
}

function Winner({ r, card }: { r: Ranking; card: WalletCard | undefined }) {
  const { colors } = useTheme();
  const name = r.card.nickname ?? r.card.name;
  return (
    <View
      style={[styles.winner, { backgroundColor: colors.surface }]}
      accessible
      accessibilityLabel={`Use this card: ${name}. ${formatUsd(r.value_cents)}, ${r.cents_per_dollar} cents per dollar. ${reasonText(r)}`}
    >
      <View style={styles.winnerArt}>
        {card ? (
          <CardArt
            name={card.card.name}
            issuer={card.card.issuer}
            network={card.card.network}
            color={card.card.color}
            annualFeeCents={card.card.annual_fee_cents}
            nickname={card.nickname}
          />
        ) : (
          <Art card={card} ranking={r} />
        )}
      </View>
      <View style={styles.winnerText}>
        <Txt variant="footnote" weight="700" color="tint" style={styles.eyebrow}>
          USE THIS CARD
        </Txt>
        <Txt variant="title2">{name}</Txt>
        <View style={styles.winnerValue}>
          <Txt variant="largeTitle" numeric color="success">
            {formatUsd(r.value_cents)}
          </Txt>
          <Txt variant="headline" numeric color="secondaryLabel">
            {r.cents_per_dollar}¢ per $1
          </Txt>
        </View>
        <Txt variant="subheadline" color="secondaryLabel">
          {reasonText(r)}
        </Txt>
      </View>
    </View>
  );
}

function OtherRow({ r, card }: { r: Ranking; card: WalletCard | undefined }) {
  const router = useRouter();
  const name = r.card.nickname ?? r.card.name;
  return (
    <Row
      leading={
        <View style={styles.thumb}>
          <Art card={card} ranking={r} />
        </View>
      }
      title={name}
      subtitle={reasonText(r)}
      detail={
        <View style={styles.otherValue}>
          <Txt numeric weight="600">
            {formatUsd(r.value_cents)}
          </Txt>
          <Txt variant="footnote" numeric color="secondaryLabel">
            {r.cents_per_dollar}¢ per $1
          </Txt>
        </View>
      }
      accessory="chevron"
      accessibilityLabel={`${name}: ${formatUsd(r.value_cents)}, ${r.cents_per_dollar} cents per dollar. ${reasonText(r)}`}
      onPress={() => {
        router.push(`/wallet/${r.card.id}`);
      }}
    />
  );
}

function Results({
  target,
  others,
  onPick,
}: {
  target: Target;
  others: Target[];
  onPick: (t: Target) => void;
}) {
  const router = useRouter();
  const wallet = useWallet();
  const [amountText, setAmountText] = useState("100.00");
  const [portal, setPortal] = useState(false);
  const amount = parseDollarsToCents(amountText);
  const amountOk = amount !== null && amount > 0;
  const lookup = useBestCard({
    ...(target.merchant ? { merchant: target.merchant } : {}),
    ...(target.category && !target.merchant ? { category: target.category } : {}),
    amount_cents: amountOk ? amount : 10000,
    portal,
  });
  const byId = new Map((wallet.data?.cards ?? []).map((c) => [c.id, c]));
  const data = lookup.data;
  const [first, ...rest] = data?.rankings ?? [];
  const winner = first && first.value_cents > 0 ? first : null;
  const list = winner ? rest : (data?.rankings ?? []);

  let body;
  if (lookup.isError) {
    body = (
      <ErrorState
        error={lookup.error}
        onRetry={() => {
          void lookup.refetch();
        }}
      />
    );
  } else if (!data) {
    body = <Loading label="Ranking your cards" />;
  } else {
    const logHref = `/add-spending?${new URLSearchParams({
      merchant: data.merchant?.name ?? "",
      ...(data.merchant ? {} : { category: data.category.slug }),
      ...(winner ? { card: winner.card.id } : {}),
    }).toString()}` as Href;
    body = (
      <>
        <Txt
          variant="subheadline"
          weight="600"
          accessibilityLiveRegion="polite"
          style={styles.inset}
        >
          {data.merchant ? `${data.merchant.name} · ` : ""}
          {data.category.name}, on {formatUsd(data.amount_cents)}
        </Txt>
        {data.notes.map((n) => (
          <Section key={n} kind="content">
            <Txt variant="subheadline">{n}</Txt>
            {n.startsWith("Add the cards") ? (
              <Button
                title="Add cards"
                variant="tinted"
                size="small"
                onPress={() => {
                  router.push("/add-card");
                }}
              />
            ) : null}
          </Section>
        ))}
        {winner ? <Winner r={winner} card={byId.get(winner.card.id)} /> : null}
        {list.length > 0 ? (
          <Section title={winner ? "Your other cards" : "Your cards"}>
            {list.map((r) => (
              <OtherRow key={r.card.id} r={r} card={byId.get(r.card.id)} />
            ))}
          </Section>
        ) : null}
        <Section>
          {data.merchant ? (
            <Row
              icon={{ ios: "storefront", android: "storefront" }}
              title={`About ${data.merchant.name}`}
              subtitle="How it codes, and reports from other cards"
              accessory="chevron"
              onPress={() => {
                router.push(`/merchant/${data.merchant?.slug ?? ""}`);
              }}
            />
          ) : null}
          <Row
            icon={{ ios: "plus", android: "add" }}
            title="Log a purchase here"
            accessory="chevron"
            onPress={() => {
              router.push(logHref);
            }}
          />
        </Section>
        <Txt variant="footnote" color="secondaryLabel" style={styles.inset}>
          As of {formatDate(data.on)}, counting caps you&apos;ve already used, your activations and
          picks, and your point values.
        </Txt>
      </>
    );
  }

  return (
    <>
      {body}
      <Section title="Options" footer="Travel portal: the card's own, e.g. Chase Travel.">
        <Field
          label="Amount ($)"
          keyboardType="decimal-pad"
          value={amountText}
          error={amountOk ? null : "Enter an amount like 100.00."}
          onChangeText={setAmountText}
        />
        <SwitchRow label="Booking through a travel portal" value={portal} onChange={setPortal} />
      </Section>
      {others.length > 0 ? (
        <Section title="Other matches">
          {others.map((t) => (
            <Row
              key={`${t.merchant ?? ""}-${t.category ?? ""}`}
              icon={
                t.merchant
                  ? { ios: "storefront", android: "storefront" }
                  : { ios: "tag", android: "sell" }
              }
              title={t.label}
              subtitle={t.merchant ? "Store" : "Category"}
              accessory="chevron"
              onPress={() => {
                haptic.selection();
                onPick(t);
              }}
            />
          ))}
        </Section>
      ) : null}
    </>
  );
}

export function BestCardScreen() {
  const params = useLocalSearchParams<{ q?: string }>();
  const client = useQueryClient();
  const searchBar = useRef<SearchBarCommands>(null);
  const [text, setText] = useState(params.q ?? "");
  const [picked, setPicked] = useState<{ target: Target; forText: string } | null>(null);
  const [memberId, setMemberId] = useState("");
  const categories = useCategories();
  const members = useHouseholdMembers().data?.members ?? [];
  const household = members.length > 1;
  const query = useDebouncedValue(text.trim(), 250);
  const merchants = useMerchantSearch(query, 6);

  // A deep link (or the Shortcut) can land here again with a new search.
  const lastQ = useRef(params.q);
  useEffect(() => {
    if (params.q !== undefined && params.q !== lastQ.current) {
      lastQ.current = params.q;
      setText(params.q);
      setPicked(null);
    }
  }, [params.q]);
  // Show the prefilled text in the native search bar once it exists.
  useEffect(() => {
    if (!params.q) return;
    const q = params.q;
    const t = setTimeout(() => {
      searchBar.current?.setText(q);
    }, 50);
    return () => {
      clearTimeout(t);
    };
  }, [params.q]);

  const categoryList = categories.data ?? [];

  const choose = (t: Target) => {
    setPicked({ target: t, forText: t.label });
    setText(t.label);
    searchBar.current?.setText(t.label);
  };

  // Candidates for the current search: exact category, catalog merchants, then categories.
  const merchantHits: Target[] =
    query.length >= 2
      ? (merchants.data ?? []).map((m) => ({
          merchant: m.slug,
          merchantName: m.name,
          category: null,
          label: m.name,
        }))
      : [];
  const categoryHits: Target[] = matchCategories(categoryList, query).map((c) => ({
    merchant: null,
    merchantName: "",
    category: c.slug,
    label: c.name,
  }));
  const exact = categoryHits.find((c) => norm(c.label) === norm(query));
  const candidates = [
    ...(exact ? [exact] : []),
    ...merchantHits,
    ...categoryHits.filter((c) => c !== exact),
  ];
  const typing = text.trim() !== "";
  const target: Target | null =
    picked?.forText === text ? picked.target : typing ? (candidates[0] ?? null) : null;
  const others = candidates.filter(
    (c) => c.merchant !== target?.merchant || c.category !== target.category,
  );
  const searching = typing && (query !== text.trim() || (query.length >= 2 && merchants.isPending));

  let content;
  if (target) {
    content = (
      <Results
        key={`${target.merchant ?? ""}-${target.category ?? ""}`}
        target={target}
        others={others.slice(0, 6)}
        onPick={choose}
      />
    );
  } else if (typing) {
    content = searching ? (
      <Loading label="Searching" />
    ) : (
      <EmptyState
        icon={{ ios: "magnifyingglass", android: "search" }}
        title={`No matches for "${text.trim()}"`}
        message="Try a store like Costco, or a category like Dining or Gas."
      />
    );
  } else {
    content = (
      <>
        {household ? (
          <Segmented
            label="Showing"
            options={[
              { value: "", label: "You" },
              ...members.filter((m) => !m.is_primary).map((m) => ({ value: m.id, label: m.name })),
            ]}
            value={memberId}
            onChange={setMemberId}
          />
        ) : null}
        <CoverageOverview
          memberId={memberId}
          household={household}
          onPickCategory={(slug, name) => {
            choose({ merchant: null, merchantName: "", category: slug, label: name });
          }}
        />
      </>
    );
  }

  return (
    <>
      <Stack.SearchBar
        ref={searchBar}
        placeholder="Which card for… a store or category"
        autoCapitalize="none"
        hideWhenScrolling={false}
        onChangeText={(e) => {
          setText(e.nativeEvent.text);
        }}
        onCancelButtonPress={() => {
          setText("");
          setPicked(null);
        }}
      />
      <Screen
        disclaimer={target ? "issuer" : false}
        onRefresh={() => client.invalidateQueries({ queryKey: ["transactions"] })}
      >
        {!typing && !target ? (
          <View style={styles.quickBlock}>
            <Txt variant="footnote" color="secondaryLabel" style={styles.inset}>
              Which card for…
            </Txt>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.quick}
            >
              {QUICK.map((q) => (
                <ActionChip
                  key={q.label}
                  label={q.label}
                  accessibilityHint={`Ranks your cards for ${q.label}`}
                  onPress={() => {
                    choose(q);
                  }}
                />
              ))}
            </ScrollView>
          </View>
        ) : null}
        {content}
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  inset: { paddingHorizontal: SPACE.xs },
  quickBlock: { gap: SPACE.sm, marginHorizontal: -SPACE.lg },
  quick: { paddingHorizontal: SPACE.lg, gap: SPACE.sm },
  winner: {
    borderRadius: RADIUS.section,
    borderCurve: "continuous",
    padding: SPACE.lg,
    gap: SPACE.lg,
  },
  winnerArt: { width: "72%", alignSelf: "center" },
  winnerText: { gap: SPACE.xs },
  eyebrow: { letterSpacing: 0.6 },
  winnerValue: { flexDirection: "row", alignItems: "baseline", gap: SPACE.md, flexWrap: "wrap" },
  thumb: { width: 48 },
  otherValue: { alignItems: "flex-end" },
});
