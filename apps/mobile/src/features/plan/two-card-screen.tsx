/**
 * Two cards you don't have, head to head (`/compare?card=a&vs=b`): one POST /fit with both
 * slugs, lined up per category with headToHead. Each row shows both rates and your best
 * card there by name, with the winner marked by a check mark (not color alone).
 */
import { feeText } from "@rp/shared/card-format";
import { cpd, headToHead, type FitResult, type HeadToHeadRow } from "@rp/shared/compare";
import { formatUsd } from "@rp/shared/format";
import { signedUsd } from "@rp/shared/recommendations";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";

import { CardArt } from "@/components/card-art";
import { CardSearch } from "@/features/plan/card-search";
import { differingRows, headToHeadA11y, winsText } from "@/features/plan/compare-logic";
import { BasisNote, toneColor } from "@/features/plan/compare-parts";
import { Reasons } from "@/features/plan/controls";
import { planHref, useCatalogCards, useFit, useWalletCards } from "@/features/plan/data";
import { DEFAULT_SPENDING, type SpendingState } from "@/features/plan/logic";
import { SpendingControls } from "@/features/plan/spending-controls";
import { LastVerified } from "@/ui/disclaimer";
import { Icon } from "@/ui/icon";
import { Row, Section } from "@/ui/list";
import { Screen } from "@/ui/screen";
import { Segmented } from "@/ui/segmented";
import { EmptyState, ErrorState, Loading } from "@/ui/states";
import { Txt, type TextColor } from "@/ui/text";
import { RADIUS, SPACE, useTheme } from "@/ui/theme";

const VIEWS = [
  { value: "differ", label: "Where they differ" },
  { value: "all", label: "All categories" },
] as const;

function MiniHero({ result, letter }: { result: FitResult; letter: string }) {
  const { colors } = useTheme();
  return (
    <View
      style={[styles.mini, { backgroundColor: colors.surface }]}
      accessible
      accessibilityLabel={`Card ${letter}: ${result.card.name}, ${result.card.issuer}. ${signedUsd(result.steady_state_net_cents)} a year after the fee, ${signedUsd(result.first_year_net_cents)} the first year, annual fee ${feeText(result.annual_fee_cents)}.`}
    >
      <CardArt
        size="sm"
        name={result.card.name}
        issuer={result.card.issuer}
        network={result.card.network}
        color={result.card.color}
        annualFeeCents={result.annual_fee_cents}
      />
      <Txt variant="caption1" color="secondaryLabel" weight="600">
        Card {letter}
      </Txt>
      <Txt variant="headline">{result.card.name}</Txt>
      <LastVerified date={result.card.last_verified_on} />
      <View>
        <Txt variant="footnote" color="secondaryLabel">
          Net a year
        </Txt>
        <Txt variant="title3" weight="700" numeric color={toneColor(result.steady_state_net_cents)}>
          {signedUsd(result.steady_state_net_cents)}
        </Txt>
      </View>
      <Txt variant="footnote" color="secondaryLabel" numeric>
        First year {signedUsd(result.first_year_net_cents)} · Fee {feeText(result.annual_fee_cents)}
      </Txt>
    </View>
  );
}

function RateCell({
  who,
  value,
  win,
  quiet,
}: {
  who: string;
  value: string;
  win: boolean;
  quiet?: boolean;
}) {
  const { colors } = useTheme();
  const color: TextColor = win ? "success" : quiet ? "secondaryLabel" : "label";
  return (
    <View style={styles.cell}>
      <View style={styles.mark}>
        {win ? (
          <Icon
            name={{ ios: "checkmark.circle.fill", android: "check_circle" }}
            size={16}
            color={colors.success}
          />
        ) : null}
      </View>
      <Txt variant="subheadline" color={color} weight={win ? "600" : "400"} style={styles.flex}>
        {who}
      </Txt>
      <Txt variant="subheadline" color={color} weight={win ? "600" : "400"} numeric>
        {value}
      </Txt>
    </View>
  );
}

function HeadRow({ row, aName, bName }: { row: HeadToHeadRow; aName: string; bName: string }) {
  return (
    <View style={styles.row} accessible accessibilityLabel={headToHeadA11y(row, aName, bName)}>
      <View style={styles.rowHead}>
        <Txt weight="600" style={styles.flex}>
          {row.category}
        </Txt>
        <Txt variant="footnote" color="secondaryLabel" numeric>
          {row.spendCents > 0 ? `${formatUsd(row.spendCents)} a year` : "No spending yet"}
        </Txt>
      </View>
      <RateCell who={aName} value={cpd(row.a.cents_per_dollar)} win={row.winner === "a"} />
      <RateCell who={bName} value={cpd(row.b.cents_per_dollar)} win={row.winner === "b"} />
      <RateCell
        who={row.yourBest ? `Your ${row.yourBest.name}` : "None of your cards"}
        value={row.yourBest ? cpd(row.yourBest.cents_per_dollar) : "–"}
        win={row.winner === "yours"}
        quiet
      />
      {row.winner === "tie" ? (
        <Txt variant="caption1" color="secondaryLabel">
          The two cards tie here.
        </Txt>
      ) : null}
    </View>
  );
}

export function TwoCardScreen({ a, b }: { a: string; b: string }) {
  const router = useRouter();
  const { fontScale } = useWindowDimensions();
  const [spending, setSpending] = useState<SpendingState>(DEFAULT_SPENDING);
  const [view, setView] = useState<"differ" | "all">("differ");
  const catalog = useCatalogCards();
  const wallet = useWalletCards();
  const cards = catalog.data?.cards ?? [];
  const held = (wallet.data?.cards ?? [])
    .filter((c) => c.status === "open")
    .map((c) => c.card.slug);
  const valid = a !== "" && b !== "" && a !== b;
  const { query: fit } = useFit(valid ? [a, b] : [], spending);

  const ra = fit.data?.results.find((r) => r.card.slug === a);
  const rb = fit.data?.results.find((r) => r.card.slug === b);
  const h = ra && rb ? headToHead(ra, rb) : null;
  const rows = h ? (view === "differ" ? differingRows(h.rows) : h.rows) : [];
  const stacked = fontScale > 1.3;

  let body;
  if (!valid) {
    body = (
      <EmptyState
        icon={{ ios: "rectangle.split.2x1", android: "compare" }}
        title={
          a === "" ? "Pick two cards" : a === b ? "Pick two different cards" : "Pick a second card"
        }
        message={
          a === ""
            ? "Search below for two cards you don't have to put side by side."
            : "Search below for a second card to put side by side."
        }
      />
    );
  } else if (fit.isPending) {
    body = <Loading label="Comparing" />;
  } else if (fit.isError) {
    body = <ErrorState error={fit.error} onRetry={() => void fit.refetch()} />;
  } else if (!ra || !rb || !h) {
    body = (
      <EmptyState
        icon={{ ios: "questionmark.square.dashed", android: "search_off" }}
        title="We couldn't find both cards"
        message="One of them isn't in the catalog. Pick another card below."
      />
    );
  } else {
    const aName = ra.card.name;
    const bName = rb.card.name;
    body = (
      <View style={styles.results} accessibilityLiveRegion="polite">
        <View style={[styles.heroes, stacked ? styles.stacked : null]}>
          <MiniHero result={ra} letter="A" />
          <MiniHero result={rb} letter="B" />
        </View>

        <Section title="Verdict" kind="content">
          <Txt variant="headline">{h.verdict}</Txt>
          <Txt variant="subheadline" color="secondaryLabel">
            {winsText(h, aName, bName)}
          </Txt>
          {h.firstYearDiffCents !== 0 ? (
            <Txt variant="subheadline" color="secondaryLabel">
              In the first year, with bonuses and credits,{" "}
              {h.firstYearDiffCents > 0 ? aName : bName} comes out{" "}
              {formatUsd(Math.abs(h.firstYearDiffCents))} ahead.
            </Txt>
          ) : null}
        </Section>

        <BasisNote
          basis={fit.data.spending_basis}
          logged={spending.logged}
          onLoggedChange={(logged) => {
            setSpending({ ...spending, logged });
          }}
          usesBudget={spending.source === "profile"}
        />

        <View style={styles.block}>
          <Txt variant="title3" weight="700" accessibilityRole="header" style={styles.intro}>
            Rates by category
          </Txt>
          <Segmented label="Show categories" options={VIEWS} value={view} onChange={setView} />
          <Section footer="Cents per $1 at each program's point value. The check mark is the best of the three.">
            {rows.length > 0
              ? rows.map((r) => <HeadRow key={r.slug} row={r} aName={aName} bName={bName} />)
              : [
                  <Row
                    key="none"
                    title={<Txt variant="subheadline">The two cards earn the same everywhere.</Txt>}
                  />,
                ]}
          </Section>
        </View>

        {[ra, rb].map((r, i) => (
          <Section
            key={r.card.slug}
            title={`Card ${i === 0 ? "A" : "B"}: where ${r.card.name} beats your cards`}
            kind="content"
          >
            {r.highlights.length > 0 ? (
              <Reasons lines={r.highlights} />
            ) : (
              <Txt variant="subheadline" color="secondaryLabel">
                Your cards already match or beat it in every category.
              </Txt>
            )}
          </Section>
        ))}

        <Section title="Each card on its own">
          {[ra, rb].map((r) => (
            <Row
              key={r.card.slug}
              title={`Full comparison: ${r.card.name}`}
              subtitle="Its rates, overlap and gains against your cards"
              accessory="chevron"
              onPress={() => {
                router.push(planHref.compare(r.card.slug));
              }}
            />
          ))}
        </Section>

        {fit.data.disclaimers.length > 0 ? (
          <Txt variant="caption1" color="secondaryLabel">
            {fit.data.disclaimers.join(" ")}
          </Txt>
        ) : null}
      </View>
    );
  }

  return (
    <>
      <Stack.Screen options={{ title: "Two cards" }} />
      <Screen disclaimer="issuer" onRefresh={() => fit.refetch()}>
        <Txt variant="subheadline" color="secondaryLabel" style={styles.intro}>
          Two cards you don&apos;t have, side by side and against your own cards.
        </Txt>
        {body}
        <Section
          title={
            valid
              ? "Compare with a different card"
              : a === ""
                ? "Choose the first card"
                : "Choose the second card"
          }
          footer={valid ? "Replaces card B." : undefined}
        >
          <CardSearch
            cards={cards}
            exclude={[a, b, ...held]}
            label={
              valid
                ? "Replace card B"
                : a === ""
                  ? "Choose the first card"
                  : "Choose the second card"
            }
            placeholder="Search for a card"
            onPick={(card) => {
              if (a === "") router.setParams({ card: card.slug });
              else router.setParams({ vs: card.slug });
            }}
          />
        </Section>
        <View style={styles.block}>
          <Txt variant="title3" weight="700" accessibilityRole="header" style={styles.intro}>
            Spending to use
          </Txt>
          <SpendingControls value={spending} onChange={setSpending} />
        </View>
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  intro: { paddingHorizontal: SPACE.xs },
  results: { gap: SPACE.xxl },
  block: { gap: SPACE.md },
  heroes: { flexDirection: "row", gap: SPACE.md },
  stacked: { flexDirection: "column" },
  mini: {
    flex: 1,
    minWidth: 0,
    borderRadius: RADIUS.tile,
    borderCurve: "continuous",
    padding: SPACE.md,
    gap: SPACE.xs,
  },
  row: { paddingHorizontal: SPACE.lg, paddingVertical: SPACE.md, gap: 4 },
  rowHead: { flexDirection: "row", alignItems: "baseline", gap: SPACE.sm },
  cell: { flexDirection: "row", alignItems: "center", gap: SPACE.xs },
  mark: { width: 18, alignItems: "center" },
});
