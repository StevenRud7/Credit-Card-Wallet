/**
 * What if (POST /recommendations/what-if, the web's What if tab): add catalog cards or take
 * yours out with chips; the yearly totals update as you go (debounced). `?add=<slug>`
 * preselects cards (the card detail screen links here).
 */
import { unwrap, type components } from "@rp/api-client";
import { formatUsd } from "@rp/shared/format";
import { signedUsd, toggle } from "@rp/shared/recommendations";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { CardSearch } from "@/features/plan/card-search";
import { BasisNote } from "@/features/plan/compare-parts";
import { Chip, ChipGroup, Figures, Reasons } from "@/features/plan/controls";
import { useCatalogCards, useWalletCards } from "@/features/plan/data";
import { DEFAULT_SPENDING, spendingInput, type SpendingState } from "@/features/plan/logic";
import { SpendingControls } from "@/features/plan/spending-controls";
import { useDebouncedValue } from "@/features/plan/use-debounced-value";
import { WhatIfChart } from "@/features/plan/what-if-chart";
import { api } from "@/lib/api";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";
import { LastVerified } from "@/ui/disclaimer";
import { Row, Section } from "@/ui/list";
import { Screen } from "@/ui/screen";
import { Segmented } from "@/ui/segmented";
import { ErrorState, Loading } from "@/ui/states";
import { Txt, type TextColor } from "@/ui/text";
import { SPACE } from "@/ui/theme";

type Totals = components["schemas"]["WalletTotals"];
type WhatIf = components["schemas"]["WhatIfResponse"];

const MAX_ADDED = 10;

const ROWS: { key: keyof Totals; label: string }[] = [
  { key: "rewards_cents", label: "Yearly rewards" },
  { key: "fees_cents", label: "Annual fees" },
  { key: "net_cents", label: "Net (rewards minus fees)" },
  { key: "benefits_cents", label: "Credits and awards you'd use" },
  { key: "net_with_benefits_cents", label: "Net with credits" },
];

const VIEWS = [
  { value: "totals", label: "Totals" },
  { value: "cards", label: "By card" },
  { value: "categories", label: "By category" },
] as const;
type Breakdown = (typeof VIEWS)[number]["value"];

function toneColor(cents: number): TextColor {
  return cents > 0 ? "success" : cents < 0 ? "warning" : "label";
}

function Change({ cents }: { cents: number }) {
  return (
    <Txt weight="600" numeric color={toneColor(cents)}>
      {signedUsd(cents)}
    </Txt>
  );
}

function Results({
  data,
  added,
  spending,
  onSpendingChange,
}: {
  data: WhatIf;
  added: number;
  spending: SpendingState;
  onSpendingChange: (next: SpendingState) => void;
}) {
  const [view, setView] = useState<Breakdown>("totals");
  const categories = [...data.new_categories, ...data.lost_categories].sort(
    (a, b) => b.gain_cents - a.gain_cents,
  );
  const noSpending = data.spend_cents === 0;
  return (
    <View style={styles.results} accessibilityLiveRegion="polite">
      <BasisNote
        basis={data.spending_basis}
        logged={spending.logged}
        onLoggedChange={(logged) => {
          onSpendingChange({ ...spending, logged });
        }}
        usesBudget={spending.source === "profile"}
      />
      <Section kind="content">
        <Figures
          items={[
            {
              label: "Net with credits",
              value: signedUsd(data.delta.net_with_benefits_cents),
              note: "change a year",
              color: toneColor(data.delta.net_with_benefits_cents),
            },
            {
              label: "Yearly rewards",
              value: formatUsd(data.after.rewards_cents),
              note: `now ${formatUsd(data.before.rewards_cents)}`,
            },
            {
              label: "Overlap",
              value: added > 0 && !noSpending ? `${data.overlap_pct}%` : "–",
              note:
                added === 0
                  ? "add a card to see it"
                  : noSpending
                    ? "no spending logged yet to overlap"
                    : "of your spending the added cards don't improve",
            },
            {
              label: "Annual fees",
              value: formatUsd(data.after.fees_cents),
              note: `now ${formatUsd(data.before.fees_cents)}`,
            },
          ]}
        />
      </Section>

      <Segmented label="Show" options={VIEWS} value={view} onChange={setView} />

      {view === "totals" ? (
        <Section title="Before and after, per year">
          {ROWS.map((row) => (
            <Row
              key={row.key}
              title={row.label}
              subtitle={`Now ${formatUsd(data.before[row.key])} · What if ${formatUsd(data.after[row.key])}`}
              detail={<Change cents={data.delta[row.key]} />}
              accessibilityLabel={`${row.label}: now ${formatUsd(data.before[row.key])}, what if ${formatUsd(data.after[row.key])}, change ${signedUsd(data.delta[row.key])}`}
            />
          ))}
        </Section>
      ) : view === "cards" ? (
        <Section title="Each card's share">
          {data.cards.map((c) => (
            <Row
              key={c.id}
              title={
                <View style={styles.cardTitle}>
                  <Txt>{c.name}</Txt>
                  {c.status !== "kept" ? (
                    <Badge
                      label={c.status === "added" ? "Added" : "Removed"}
                      tone={c.status === "added" ? "tint" : "neutral"}
                    />
                  ) : null}
                </View>
              }
              subtitle={`Rewards now ${formatUsd(c.before_cents)} · What if ${formatUsd(c.after_cents)}`}
              detail={<Change cents={c.after_cents - c.before_cents} />}
              accessibilityLabel={`${c.name}${c.status === "kept" ? "" : `, ${c.status}`}: rewards now ${formatUsd(c.before_cents)}, what if ${formatUsd(c.after_cents)}`}
            />
          ))}
        </Section>
      ) : (
        <Section
          title="By category"
          kind={categories.length > 0 ? "content" : "rows"}
          footer="Only categories that change are shown."
        >
          {categories.length === 0 ? (
            <Row title="No category changes" subtitle="Your best card stays the same everywhere." />
          ) : (
            <>
              <WhatIfChart gains={categories} />
              {categories.map((g) => (
                <View
                  key={g.category.slug}
                  style={styles.categoryRow}
                  accessible
                  accessibilityLabel={`${g.category.name}: now ${formatUsd(g.before_cents)}, what if ${formatUsd(g.after_cents)}, change ${signedUsd(g.gain_cents)}`}
                >
                  <View style={styles.flex}>
                    <Txt variant="subheadline">{g.category.name}</Txt>
                    <Txt variant="caption1" color="secondaryLabel" numeric>
                      {formatUsd(g.before_cents)} → {formatUsd(g.after_cents)} on{" "}
                      {formatUsd(g.spend_cents)}
                    </Txt>
                  </View>
                  <Change cents={g.gain_cents} />
                </View>
              ))}
            </>
          )}
        </Section>
      )}

      {[...data.new_programs, ...data.lost_programs].length > 0 ||
      data.pooling_changes.length > 0 ? (
        <Section kind="content" title="Programs">
          {data.new_programs.length > 0 ? (
            <Txt variant="subheadline">
              New program: {data.new_programs.map((p) => p.name).join(", ")}
            </Txt>
          ) : null}
          {data.lost_programs.length > 0 ? (
            <Txt variant="subheadline">
              Program you&apos;d lose: {data.lost_programs.map((p) => p.name).join(", ")}
            </Txt>
          ) : null}
          {data.pooling_changes.map((p) => (
            <Txt key={p.user_card_id} variant="subheadline">
              Your {p.card_name} would earn {p.to_program.name} instead of {p.from_program.name} (
              {signedUsd(p.extra_cents)} a year).
            </Txt>
          ))}
        </Section>
      ) : null}

      <Section title="Why" prominent kind="content">
        <Reasons lines={data.reasons} />
      </Section>
      {data.disclaimers.length > 0 ? (
        <Txt variant="caption1" color="secondaryLabel">
          {data.disclaimers.join(" ")}
        </Txt>
      ) : null}
    </View>
  );
}

export function WhatIfScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ add?: string }>();
  const [added, setAdded] = useState<string[]>(() =>
    (typeof params.add === "string" ? params.add : "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, MAX_ADDED),
  );
  const [removed, setRemoved] = useState<string[]>([]);
  const [spending, setSpending] = useState<SpendingState>(DEFAULT_SPENDING);
  const wallet = useWalletCards();
  const catalog = useCatalogCards();
  const bySlug = new Map((catalog.data?.cards ?? []).map((c) => [c.slug, c]));

  // Debounce a string so the settled value only changes when the request does.
  const request = JSON.parse(
    useDebouncedValue(JSON.stringify({ added, removed, spending }), 300),
  ) as { added: string[]; removed: string[]; spending: SpendingState };
  const input = spendingInput(request.spending);
  const body =
    "error" in input
      ? null
      : { ...input, add_card_slugs: request.added, remove_user_card_ids: request.removed };
  const result = useQuery({
    queryKey: ["recommendations", "what-if", body],
    queryFn: () =>
      body
        ? unwrap(api.POST("/api/v1/recommendations/what-if", { body }))
        : Promise.reject(new Error("Nothing to work out yet.")),
    enabled: body !== null,
    placeholderData: keepPreviousData,
  });

  const memberId = spending.memberId;
  const memberCards = (wallet.data?.cards ?? []).filter(
    (c) =>
      c.status === "open" &&
      (memberId ? c.member.id === memberId : c.member.id === result.data?.member.id),
  );

  return (
    <>
      <Stack.Screen options={{ title: "What if" }} />
      <Screen disclaimer="issuer" onRefresh={() => result.refetch()}>
        <Txt variant="subheadline" color="secondaryLabel" style={styles.intro}>
          Try cards alongside yours, or take some out, and see what changes in a year.
        </Txt>
        <Section
          title="Your cards"
          kind="content"
          footer="Tap a card to take it out of your wallet here; tap again to put it back."
        >
          {wallet.isPending ? (
            <Loading label="Loading your cards" />
          ) : memberCards.length === 0 ? (
            <View style={styles.empty}>
              <Txt variant="subheadline" color="secondaryLabel">
                No open cards here yet.
              </Txt>
              <Button
                title="Add a card"
                variant="tinted"
                size="small"
                icon={{ ios: "plus", android: "add" }}
                onPress={() => {
                  router.push("/add-card");
                }}
              />
            </View>
          ) : (
            <ChipGroup>
              {memberCards.map((c) => {
                const out = removed.includes(c.id);
                const name = c.nickname ?? c.card.name;
                return (
                  <Chip
                    key={c.id}
                    label={name}
                    selected={!out}
                    icon={
                      out
                        ? { ios: "minus", android: "remove" }
                        : { ios: "checkmark", android: "check" }
                    }
                    accessibilityLabel={`${name}, ${out ? "taken out" : "in your wallet"}`}
                    onPress={() => {
                      setRemoved((r) => toggle(r, c.id));
                    }}
                  />
                );
              })}
            </ChipGroup>
          )}
        </Section>

        <Section
          title="Cards to add"
          footer={
            added.length === 0
              ? "Try cards from the catalog alongside yours."
              : "Tap a card to take it out."
          }
        >
          {added.length > 0 ? (
            <View style={styles.added}>
              {added.map((slug) => {
                const card = bySlug.get(slug);
                const name = card?.name ?? slug;
                return (
                  <View key={slug} style={styles.addedItem}>
                    <Chip
                      role="button"
                      label={name}
                      selected
                      icon={{ ios: "xmark", android: "close" }}
                      accessibilityLabel={`Take ${name} out`}
                      onPress={() => {
                        setAdded((a) => a.filter((s) => s !== slug));
                      }}
                    />
                    {card ? <LastVerified date={card.last_verified_on} /> : null}
                  </View>
                );
              })}
            </View>
          ) : null}
          {added.length < MAX_ADDED ? (
            <CardSearch
              cards={catalog.data?.cards ?? []}
              exclude={added}
              label="Add a catalog card"
              placeholder="Add a card"
              onPick={(card) => {
                setAdded((a) => (a.includes(card.slug) ? a : [...a, card.slug]));
              }}
            />
          ) : null}
        </Section>

        <SpendingControls
          value={spending}
          onChange={(next) => {
            // Removed cards belong to one member's wallet.
            if (next.memberId !== spending.memberId) setRemoved([]);
            setSpending(next);
          }}
        />

        {body === null ? null : result.isPending ? (
          <Loading label="Working it out" />
        ) : result.isError ? (
          <ErrorState error={result.error} onRetry={() => void result.refetch()} />
        ) : (
          <Results
            data={result.data}
            added={request.added.length}
            spending={spending}
            onSpendingChange={setSpending}
          />
        )}
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  intro: { paddingHorizontal: SPACE.xs },
  empty: { gap: SPACE.sm, alignItems: "flex-start" },
  added: { gap: SPACE.sm, paddingHorizontal: SPACE.lg, paddingTop: SPACE.md },
  addedItem: { gap: 4 },
  cardTitle: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.xs },
  categoryRow: { flexDirection: "row", alignItems: "center", gap: SPACE.md },
  results: { gap: SPACE.xxl },
});
