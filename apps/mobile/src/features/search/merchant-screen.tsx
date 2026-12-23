/**
 * A merchant (web: merchants/[slug], merchant-view.tsx): how it usually codes and where
 * that comes from, confirmed codings on specific cards, the best of your cards for it,
 * and "Report wrong category".
 */
import { ApiError, unwrap } from "@rp/api-client";
import { formatDate, formatUsd } from "@rp/shared/format";
import { useQuery } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";

import { CardArt } from "@/components/card-art";
import { reportHref } from "@/features/search/report-coding-screen";
import { useBestCard, useWallet } from "@/features/spending/queries";
import { api } from "@/lib/api";
import { CATALOG_KEY } from "@/lib/keys";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";
import { Row, Section } from "@/ui/list";
import { Screen } from "@/ui/screen";
import { EmptyState, Loading } from "@/ui/states";
import { Txt } from "@/ui/text";
import { SPACE, useTheme } from "@/ui/theme";

const CONFIDENCE: Record<"high" | "medium" | "low", string> = {
  high: "High confidence",
  medium: "Medium confidence",
  low: "Low confidence",
};

function BestCards({ slug }: { slug: string }) {
  const router = useRouter();
  const wallet = useWallet();
  const lookup = useBestCard({ merchant: slug, amount_cents: 10000, portal: false });
  const byId = new Map((wallet.data?.cards ?? []).map((c) => [c.id, c]));
  if (lookup.isPending) return <Loading label="Ranking your cards" />;
  if (lookup.isError || lookup.data.rankings.length === 0) return null;
  const top = lookup.data.rankings.slice(0, 3);
  return (
    <Section
      title="Your best cards here"
      footer={`Per $100 spent, as of ${formatDate(lookup.data.on)}, counting caps you've used.`}
    >
      {top.map((r, i) => {
        const card = byId.get(r.card.id);
        const name = r.card.nickname ?? r.card.name;
        return (
          <Row
            key={r.card.id}
            leading={
              <View style={styles.thumb}>
                <CardArt
                  size="sm"
                  name={card?.card.name ?? r.card.name}
                  issuer={card?.card.issuer ?? ""}
                  network={card?.card.network ?? ""}
                  color={r.card.color}
                  annualFeeCents={card?.card.annual_fee_cents}
                />
              </View>
            }
            title={
              <View style={styles.titleLine}>
                <Txt weight="500" style={styles.shrink}>
                  {name}
                </Txt>
                {i === 0 && r.value_cents > 0 ? <Badge label="Best" tone="success" /> : null}
              </View>
            }
            subtitle={[...r.reasons, r.program].join(" · ")}
            detail={`${r.cents_per_dollar}¢ per $1`}
            accessory="chevron"
            accessibilityLabel={`${name}${i === 0 && r.value_cents > 0 ? ", best" : ""}: ${r.cents_per_dollar} cents per dollar, ${formatUsd(r.value_cents)} on $100`}
            onPress={() => {
              router.push(`/wallet/${r.card.id}`);
            }}
          />
        );
      })}
    </Section>
  );
}

export function MerchantScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const merchant = useQuery({
    queryKey: [...CATALOG_KEY, "merchant", slug],
    queryFn: () =>
      unwrap(api.GET("/api/v1/catalog/merchants/{slug}", { params: { path: { slug } } })),
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
  });

  if (merchant.isPending) {
    return (
      <Screen>
        <Loading label="Loading the merchant" />
      </Screen>
    );
  }
  if (merchant.isError) {
    const missing = merchant.error instanceof ApiError && merchant.error.status === 404;
    return (
      <>
        <Stack.Screen options={{ title: "Merchant" }} />
        <Screen>
          <EmptyState
            icon={
              missing
                ? { ios: "questionmark.circle", android: "help" }
                : { ios: "exclamationmark.triangle", android: "warning" }
            }
            title={missing ? "We don't know that merchant" : "We couldn't load this merchant"}
            message={missing ? undefined : "Check your connection and try again."}
            action={
              missing ? (
                <Button
                  title="Which card for a store?"
                  variant="tinted"
                  onPress={() => {
                    router.back();
                  }}
                />
              ) : (
                <Button
                  title="Try again"
                  variant="tinted"
                  onPress={() => {
                    void merchant.refetch();
                  }}
                />
              )
            }
          />
        </Screen>
      </>
    );
  }
  const m = merchant.data;
  return (
    <>
      <Stack.Screen options={{ title: m.name }} />
      <Screen disclaimer="issuer" onRefresh={() => merchant.refetch()}>
        <View style={styles.hero}>
          <Txt variant="title1" accessibilityRole="header">
            {m.name}
          </Txt>
          {m.aliases.length > 0 ? (
            <Txt variant="subheadline" color="secondaryLabel">
              Also known as {m.aliases.join(", ")}
            </Txt>
          ) : null}
        </View>

        <Section title="How it usually codes" footer={m.disclaimer}>
          <Row
            icon={{ ios: "tag.fill", android: "sell" }}
            iconColor={colors.tint}
            title={m.default_category.name}
            subtitle={m.source ? `Source: ${m.source}` : undefined}
            detail={<Badge label={CONFIDENCE[m.confidence]} />}
          />
        </Section>

        <BestCards slug={m.slug} />

        <Section
          title="Confirmed on specific cards"
          footer={
            m.codings.length === 0
              ? "No confirmed reports yet. If a purchase here earned a different category on your card, let us know."
              : undefined
          }
        >
          {m.codings.map((c) => (
            <Row
              key={`${c.card?.slug ?? ""}-${c.network?.slug ?? ""}-${c.category.slug}`}
              title={`${c.card ? c.card.name : `Any ${c.network?.name ?? ""} card`} codes as ${c.category.name}`}
              subtitle={`${c.report_count === 1 ? "1 report" : `${c.report_count} reports`} · confirmed ${formatDate(c.confirmed_on)}`}
              accessory={c.card ? "chevron" : undefined}
              onPress={
                c.card
                  ? () => {
                      router.push(`/card/${c.card?.slug ?? ""}`);
                    }
                  : undefined
              }
            />
          ))}
          <Row
            icon={{ ios: "flag", android: "flag" }}
            title="Report wrong category"
            accessibilityHint="Tell us the category a purchase here earned on your card"
            onPress={() => {
              router.push(reportHref("/report-merchant", { slug: m.slug, name: m.name }));
            }}
          />
        </Section>
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  hero: { gap: SPACE.xs, paddingHorizontal: SPACE.xs },
  thumb: { width: 48 },
  titleLine: { flexDirection: "row", alignItems: "center", gap: SPACE.sm, flexWrap: "wrap" },
  shrink: { flexShrink: 1 },
});
