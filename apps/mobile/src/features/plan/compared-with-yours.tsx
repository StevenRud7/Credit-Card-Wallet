/**
 * "Compared with your cards" on a catalog card's detail screen: POST /fit with that one
 * slug, then the reward overlap and the biggest rate differences, each naming your card.
 * Links to the full comparison and to two-card compare.
 */
import { cpd, signedCpd, type CategoryRate } from "@rp/shared/compare";
import { signedUsd } from "@rp/shared/recommendations";
import { useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { CardSearch } from "@/features/plan/card-search";
import { rateA11y, rewardOverlap, yourCardName } from "@/features/plan/compare-logic";
import { planHref, useCatalogCards, useFit, useWalletCards } from "@/features/plan/data";
import { DEFAULT_SPENDING } from "@/features/plan/logic";
import { Meter } from "@/ui/badge";
import { Button } from "@/ui/button";
import { Row, Section } from "@/ui/list";
import { Txt } from "@/ui/text";
import { SPACE } from "@/ui/theme";

const TOP = 3;

/** The biggest edges (up to `n`), then the biggest shortfall: what stands out against yours. */
export function topDifferences(rates: readonly CategoryRate[], n = TOP): CategoryRate[] {
  const edge = (r: CategoryRate) => Number(r.edge_cents_per_dollar);
  const better = rates.filter((r) => r.verdict === "better").sort((x, y) => edge(y) - edge(x));
  const worse = rates.filter((r) => r.verdict === "worse").sort((x, y) => edge(x) - edge(y));
  return [...better.slice(0, n), ...worse.slice(0, 1)];
}

export function ComparedWithYours({ slug, name }: { slug: string; name: string }) {
  const router = useRouter();
  const [picking, setPicking] = useState(false);
  const wallet = useWalletCards();
  const catalog = useCatalogCards();
  const openSlugs = (wallet.data?.cards ?? [])
    .filter((c) => c.status === "open")
    .map((c) => c.card.slug);
  const held = openSlugs.includes(slug);
  const { query: fit } = useFit([slug], DEFAULT_SPENDING, {
    delayMs: 0,
    enabled: wallet.isSuccess && !held,
  });
  const result = fit.data?.results.find((r) => r.card.slug === slug);

  const twoCards = (
    <>
      <Row
        icon={{ ios: "rectangle.split.2x1", android: "compare" }}
        title="Compare with another card"
        subtitle="Two cards side by side, and against yours"
        accessory={picking ? "check" : "chevron"}
        onPress={() => {
          setPicking(!picking);
        }}
      />
      {picking ? (
        <CardSearch
          cards={catalog.data?.cards ?? []}
          exclude={[slug, ...openSlugs]}
          label={`Compare ${name} with`}
          placeholder="Search for the other card"
          onPick={(other) => {
            setPicking(false);
            router.push(planHref.twoCards(slug, other.slug));
          }}
        />
      ) : null}
    </>
  );

  if (held) {
    return (
      <Section title="Compared with your cards" prominent footer="It's already in your wallet.">
        <Row
          icon={{ ios: "checkmark.circle.fill", android: "check_circle" }}
          title="You have this card"
          subtitle="Compare looks at cards you don't have yet."
        />
        {twoCards}
      </Section>
    );
  }

  let summary;
  if (fit.isError || wallet.isError) {
    summary = (
      <Row
        title={<Txt variant="subheadline">Couldn&apos;t compare it with your cards.</Txt>}
        detail={
          <Button
            title="Try again"
            variant="plain"
            size="small"
            onPress={() => {
              void wallet.refetch();
              void fit.refetch();
            }}
          />
        }
      />
    );
  } else if (!result) {
    summary = (
      <Row
        title={
          <Txt variant="subheadline" color="secondaryLabel">
            Comparing with your cards…
          </Txt>
        }
      />
    );
  } else {
    const overlap = rewardOverlap(result);
    const diffs = topDifferences(result.rates);
    summary = [
      <View key="overlap" style={styles.overlap}>
        <View style={styles.head}>
          <Txt variant="subheadline" weight="600" style={styles.flex}>
            Reward overlap
          </Txt>
          <Txt variant="subheadline" numeric color="secondaryLabel">
            {overlap.pct}%
          </Txt>
        </View>
        <Meter value={overlap.pct} label={`Reward overlap: ${overlap.text}`} />
        <Txt variant="footnote" color="secondaryLabel">
          {overlap.text}
        </Txt>
        <Txt variant="footnote" color="secondaryLabel" numeric>
          On your spending: {signedUsd(result.steady_state_net_cents)} a year after the fee.
        </Txt>
      </View>,
      ...diffs.map((r) => (
        <Row
          key={r.category.slug}
          title={r.category.name}
          subtitle={`This card ${cpd(r.candidate.cents_per_dollar)} vs ${yourCardName(r)}${r.your_best ? ` ${cpd(r.your_best.cents_per_dollar)}` : ""}`}
          detail={
            <Txt
              weight="600"
              numeric
              color={
                r.verdict === "better" ? "success" : r.verdict === "worse" ? "warning" : "label"
              }
            >
              {signedCpd(r.edge_cents_per_dollar)}
            </Txt>
          }
          accessibilityLabel={rateA11y(r)}
        />
      )),
      <Row
        key="full"
        icon={{ ios: "chart.bar.xaxis", android: "bar_chart" }}
        title="See the full comparison"
        subtitle="Every category, overlap and gains on your spending"
        accessory="chevron"
        onPress={() => {
          router.push(planHref.compare(slug));
        }}
      />,
    ];
  }

  return (
    <Section
      title="Compared with your cards"
      prominent
      footer="Cents per $1 against your best open card in each category."
    >
      {summary}
      {twoCards}
    </Section>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  overlap: { paddingHorizontal: SPACE.lg, paddingVertical: SPACE.md, gap: SPACE.xs },
  head: { flexDirection: "row", alignItems: "baseline", gap: SPACE.sm },
});
