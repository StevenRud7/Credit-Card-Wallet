/**
 * Coverage, the Best card tab with an empty search (web: coverage-view.tsx and
 * coverage-map.tsx's phone layout): the best card per category, where cards double up,
 * the gaps none of them covers well, cards that never win, and points pooling.
 */
import {
  coverageRows,
  hasSpending,
  listing,
  neverWins,
  overlapGroups,
  rateText,
  visibleRows,
  type Coverage,
  type CoverageCard,
  type MatrixRow,
} from "@rp/shared/coverage";
import { formatDate, formatUsd } from "@rp/shared/format";
import { findCardHref } from "@rp/shared/next-card";
import { unwrap } from "@rp/api-client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { CardArt } from "@/components/card-art";
import { EcosystemSection } from "@/features/search/ecosystem-section";
import { api } from "@/lib/api";
import { COVERAGE_KEY } from "@/lib/keys";
import { toAppHref } from "@/lib/links";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";
import { Disclaimer } from "@/ui/disclaimer";
import { Row, Section } from "@/ui/list";
import { EmptyState, ErrorState, Loading } from "@/ui/states";
import { Txt } from "@/ui/text";
import { SPACE, useTheme } from "@/ui/theme";

const LIMIT = 4;

export function CardThumb({ card }: { card: CoverageCard | undefined }) {
  if (!card) return <View style={styles.thumb} />;
  return (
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
  );
}

function spendText(row: MatrixRow): string {
  return row.spendCents > 0 ? `${formatUsd(row.spendCents)} a year` : "No spending yet";
}

/** The best card's edge over the runner-up, in words (the web's edgeText). */
function edgeText(row: MatrixRow): string | null {
  if (row.status !== "covered" || !row.runnerUp) return null;
  if (row.gainCents > 0) return `+${formatUsd(row.gainCents)} a year`;
  if (row.gainPerDollar !== "0") return `+${rateText(row.gainPerDollar)} per $1`;
  return null;
}

function CategoryRow({
  row,
  cards,
  onPick,
}: {
  row: MatrixRow;
  cards: Map<string, CoverageCard>;
  onPick: (slug: string, name: string) => void;
}) {
  const router = useRouter();
  const best = row.best;
  const earns = best !== null && best.cents_per_dollar !== "0";
  const tied = row.status === "overlap" ? row.leaders : [];
  const edge = edgeText(row);
  const who = !earns
    ? "None of your cards earns anything here"
    : tied.length > 1
      ? `Tied: ${listing(
          tied.map((c) => c.name),
          2,
        )}`
      : `${best.name}${row.catchAll ? " · via your catch-all card" : ""}`;
  const next =
    row.status === "covered" && row.runnerUp
      ? `Next best: ${row.runnerUp.name} · ${rateText(row.runnerUp.cents_per_dollar)}${edge ? ` (${edge})` : ""}`
      : null;
  const status = row.status === "gap" ? "Gap" : row.status === "overlap" ? "Overlap" : null;
  return (
    <Row
      leading={<CardThumb card={best ? cards.get(best.user_card_id) : undefined} />}
      title={
        <View style={styles.titleLine}>
          <Txt weight="500" style={styles.shrink}>
            {row.name}
          </Txt>
          {status ? (
            <Badge label={status} tone={row.status === "gap" ? "warning" : "neutral"} />
          ) : null}
        </View>
      }
      subtitle={
        <View>
          <Txt variant="subheadline" color="secondaryLabel">
            {who}
          </Txt>
          <Txt variant="footnote" color="tertiaryLabel">
            {spendText(row)}
            {next ? ` · ${next}` : ""}
          </Txt>
        </View>
      }
      detail={
        earns ? (
          <Txt numeric weight="600" color={row.status === "covered" ? "tint" : "label"}>
            {rateText(best.cents_per_dollar)}
          </Txt>
        ) : undefined
      }
      accessory="chevron"
      accessibilityLabel={`${row.name}${status ? `, ${status.toLowerCase()}` : ""}. ${who}${earns ? `, ${best.cents_per_dollar} cents per dollar` : ""}. ${spendText(row)}.${next ? ` ${next}.` : ""}`}
      accessibilityHint={
        row.status === "gap" ? `Find a card for ${row.name}` : "Shows which card to use"
      }
      onPress={() => {
        if (row.status === "gap" || !best) router.push(toAppHref(findCardHref(row.slug)));
        else onPick(row.slug, row.name);
      }}
    />
  );
}

function ShowMore({
  open,
  total,
  noun,
  onToggle,
}: {
  open: boolean;
  total: number;
  noun: string;
  onToggle: () => void;
}) {
  return (
    <Row
      title={open ? "Show fewer" : `Show all ${total} ${noun}`}
      onPress={onToggle}
      accessibilityHint={open ? "Collapses the list" : "Expands the list"}
    />
  );
}

function StandsOut({ data }: { data: Coverage }) {
  const router = useRouter();
  const { colors } = useTheme();
  const [allOverlaps, setAllOverlaps] = useState(false);
  const [allGaps, setAllGaps] = useState(false);
  const cards = new Map(data.cards.map((c) => [c.id, c]));
  const groups = overlapGroups(data);
  const gaps = coverageRows(data).filter((r) => r.status === "gap");
  const idle = neverWins(data);
  return (
    <>
      <Section
        title={`Cards doubling up (${groups.length})`}
        footer={
          groups.length > 0
            ? "Where cards earn the same, you don't need both for those purchases."
            : undefined
        }
      >
        {groups.length === 0 ? (
          <Row title="None: every category has one clear best card." />
        ) : (
          (allOverlaps ? groups : groups.slice(0, LIMIT)).map((g) => (
            <Row
              key={g.cardIds.join("|")}
              icon={{ ios: "equal", android: "drag_handle" }}
              iconColor={colors.tertiaryLabel}
              title={`${listing(g.cardNames)} earn the same on ${listing(g.categories)}.`}
              subtitle={
                g.catchAllOnly
                  ? "Each earns its everywhere rate there, so any of them works."
                  : "Use either one: you don't need both for these."
              }
            />
          ))
        )}
        {groups.length > LIMIT ? (
          <ShowMore
            open={allOverlaps}
            total={groups.length}
            noun="overlaps"
            onToggle={() => {
              setAllOverlaps(!allOverlaps);
            }}
          />
        ) : null}
      </Section>

      <Section
        title={`Gaps (${gaps.length})`}
        footer={
          gaps.length === 0
            ? `None: a card earns at least ${rateText(data.gap_threshold)} per $1 everywhere.`
            : `None of your cards earns ${rateText(data.gap_threshold)} per $1 or more here. Tap one to find a card for it.`
        }
      >
        {gaps.length === 0 ? (
          <Row
            icon={{ ios: "checkmark", android: "check" }}
            iconColor={colors.success}
            title="No gaps"
          />
        ) : (
          (allGaps ? gaps : gaps.slice(0, LIMIT)).map((g) => (
            <Row
              key={g.slug}
              icon={{ ios: "exclamationmark.triangle.fill", android: "warning" }}
              iconColor={colors.warning}
              title={g.spendCents > 0 ? `${g.name} · ${formatUsd(g.spendCents)} a year` : g.name}
              subtitle={
                g.best && g.best.cents_per_dollar !== "0"
                  ? `Best you have: ${g.best.name}, ${rateText(g.best.cents_per_dollar)} per $1`
                  : "None of your cards earns anything here"
              }
              accessory="chevron"
              accessibilityHint={`Find a card for ${g.name}`}
              onPress={() => {
                router.push(toAppHref(findCardHref(g.slug)));
              }}
            />
          ))
        )}
        {gaps.length > LIMIT ? (
          <ShowMore
            open={allGaps}
            total={gaps.length}
            noun="gaps"
            onToggle={() => {
              setAllGaps(!allGaps);
            }}
          />
        ) : null}
      </Section>

      <Section title={`Cards that never win (${idle.length})`}>
        {idle.length === 0 ? (
          <Row title="None: each of your cards is the best somewhere." />
        ) : (
          idle.map((c) => (
            <Row
              key={c.user_card_id}
              leading={<CardThumb card={cards.get(c.user_card_id)} />}
              title={c.name}
              subtitle={
                c.annual_fee_cents > 0 ? (
                  <Txt variant="subheadline" color="warning">
                    Costs {formatUsd(c.annual_fee_cents)} a year but isn&apos;t your best card in
                    any category. Check that its credits and perks are worth it.
                  </Txt>
                ) : (
                  "Not your best card anywhere. It has no annual fee, so it costs nothing to keep."
                )
              }
              accessory="chevron"
              onPress={() => {
                router.push(`/wallet/${c.user_card_id}`);
              }}
            />
          ))
        )}
      </Section>
    </>
  );
}

/** The coverage overview for a member ("" = you). */
export function CoverageOverview({
  memberId,
  household,
  onPickCategory,
}: {
  memberId: string;
  household: boolean;
  /** A covered category was tapped: rank the cards for it. */
  onPickCategory: (slug: string, name: string) => void;
}) {
  const router = useRouter();
  const [showAll, setShowAll] = useState(false);
  const query = useQuery({
    queryKey: [...COVERAGE_KEY, memberId || null],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/rewards/coverage", {
          params: { query: memberId ? { member_id: memberId } : {} },
        }),
      ),
    placeholderData: keepPreviousData,
    // Adding or closing a card changes coverage: check whenever the tab opens.
    refetchOnMount: "always",
  });

  if (query.isPending) return <Loading label="Loading your coverage" />;
  if (query.isError) {
    return (
      <ErrorState
        error={query.error}
        onRetry={() => {
          void query.refetch();
        }}
      />
    );
  }
  const data = query.data;
  if (data.cards.length === 0) {
    return (
      <EmptyState
        icon={{ ios: "creditcard", android: "credit_card" }}
        title={
          memberId ? `No open cards for ${data.member.name}` : "Add your cards to see your coverage"
        }
        message="Once your cards are in, this shows the best card for each kind of purchase, where your cards double up, and the categories none of them covers well."
        action={
          <View style={styles.actions}>
            <Button
              title="Add a card"
              icon={{ ios: "plus", android: "add" }}
              onPress={() => {
                router.push("/add-card");
              }}
            />
            <Button
              title="Browse cards"
              variant="tinted"
              onPress={() => {
                router.push(toAppHref("/next?tab=browse"));
              }}
            />
          </View>
        }
      />
    );
  }
  const cards = new Map(data.cards.map((c) => [c.id, c]));
  const all = coverageRows(data);
  const { rows, hidden } = visibleRows(all, showAll);
  const picks = data.reasons.filter((r) => r.includes(": use "));
  return (
    <>
      <Section
        title="Best card by category"
        prominent
        footer={
          hasSpending(data)
            ? "Most spending first. Rates are cents per $1 at your point values."
            : "No spending yet, so every category is in the usual order. Log spending to sort by what you spend most on."
        }
      >
        {rows.map((row) => (
          <CategoryRow key={row.slug} row={row} cards={cards} onPick={onPickCategory} />
        ))}
        {hidden > 0 || showAll ? (
          <ShowMore
            open={showAll}
            total={all.length}
            noun="categories"
            onToggle={() => {
              setShowAll(!showAll);
            }}
          />
        ) : null}
      </Section>

      {picks.length > 0 ? (
        <Section title="Your top picks" kind="content">
          {picks.map((line) => (
            <Txt key={line} variant="subheadline">
              {line}.
            </Txt>
          ))}
        </Section>
      ) : null}

      <View style={styles.block}>
        <Txt variant="title3" weight="700" accessibilityRole="header" style={styles.heading}>
          What stands out
        </Txt>
        <StandsOut data={data} />
      </View>

      <EcosystemSection memberId={memberId} />

      <View style={styles.block}>
        <Txt variant="footnote" color="secondaryLabel" center>
          Based on {household ? `${data.member.name}'s ` : "your "}spending from{" "}
          {formatDate(data.period_start)} to {formatDate(data.period_end)}, with the cap room left
          today. {data.disclaimers.join(" ")}
        </Txt>
        <Disclaimer issuer />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  thumb: { width: 48 },
  titleLine: { flexDirection: "row", alignItems: "center", gap: SPACE.sm, flexWrap: "wrap" },
  shrink: { flexShrink: 1 },
  block: { gap: SPACE.lg },
  heading: { paddingHorizontal: SPACE.xs },
  actions: { gap: SPACE.md, alignItems: "center" },
});
