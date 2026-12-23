/**
 * Points pooling (web: ecosystem-view.tsx): the programs your cards earn into, the pooling
 * working for you (including through household members' cards), and pooling you could
 * unlock. Sources open in the in-app browser (plain links, never referral links).
 */
import { unwrap, type components } from "@rp/api-client";
import { formatUsd } from "@rp/shared/format";
import { compareHref } from "@rp/shared/next-card";
import { CONFIDENCE, SHARING_SCOPE } from "@rp/shared/recommendations";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { StyleSheet, View } from "react-native";

import { api } from "@/lib/api";
import { toAppHref } from "@/lib/links";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";
import { Row, Section } from "@/ui/list";
import { Stat, StatRow } from "@/ui/stat";
import { ErrorState, Loading } from "@/ui/states";
import { Txt } from "@/ui/text";
import { SPACE, useTheme } from "@/ui/theme";

type Sharing = components["schemas"]["HouseholdSharing"];

/** Who can receive a program's points, in plain words (the web's SharingText). */
export function sharingText(sharing: Sharing | null): string {
  if (!sharing) return "Not researched yet.";
  return `${SHARING_SCOPE[sharing.scope]}${sharing.max_recipients ? ` (up to ${sharing.max_recipients})` : ""}${sharing.allowed && !sharing.fee_free && sharing.fee ? `, fee: ${sharing.fee}` : ""}.`;
}

function Sources({ sharing }: { sharing: Sharing }) {
  return (
    <View style={styles.sources}>
      <Txt variant="caption1" color="tertiaryLabel">
        {CONFIDENCE[sharing.confidence]}
      </Txt>
      {sharing.sources.map((url, i) => (
        <Button
          key={url}
          title={`Source ${i + 1}`}
          variant="plain"
          size="small"
          accessibilityHint="Opens the source in the browser"
          onPress={() => {
            void WebBrowser.openBrowserAsync(url);
          }}
        />
      ))}
    </View>
  );
}

export function EcosystemSection({ memberId }: { memberId: string }) {
  const router = useRouter();
  const { colors } = useTheme();
  const query = useQuery({
    queryKey: ["recommendations", "ecosystem", memberId || null],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/recommendations/ecosystem", {
          params: { query: memberId ? { member_id: memberId } : {} },
        }),
      ),
    placeholderData: keepPreviousData,
  });

  const heading = (
    <View style={styles.heading}>
      <Txt variant="title3" weight="700" accessibilityRole="header">
        Points pooling
      </Txt>
      <Txt variant="footnote" color="secondaryLabel">
        The programs your cards earn into, the pooling working for you (including through household
        members&apos; cards), and pooling you could unlock.
      </Txt>
    </View>
  );
  if (query.isPending) {
    return (
      <View style={styles.block}>
        {heading}
        <Loading label="Loading your programs" />
      </View>
    );
  }
  if (query.isError) {
    return (
      <View style={styles.block}>
        {heading}
        <ErrorState
          error={query.error}
          onRetry={() => {
            void query.refetch();
          }}
        />
      </View>
    );
  }
  const data = query.data;
  return (
    <View style={styles.block}>
      {heading}
      <StatRow>
        <Stat
          label="Yearly rewards"
          value={formatUsd(data.rewards_cents)}
          note="on your last 12 months of spending"
        />
        <Stat
          label="Pooling adds"
          value={formatUsd(data.pooling_value_cents)}
          color={data.pooling_value_cents > 0 ? "success" : "label"}
          note="of that, from cards that pool points"
        />
      </StatRow>

      <Section title="Your programs">
        {data.programs.map((p) => (
          <Row
            key={p.program.slug}
            title={p.program.name}
            detail={`${p.cpp}¢ per point`}
            subtitle={
              <View style={styles.programText}>
                <Txt variant="subheadline" color="secondaryLabel">
                  Earned by{" "}
                  {p.cards.map((c) => (c.member ? `${c.name} (${c.member})` : c.name)).join(", ")}
                </Txt>
                {p.kind !== "cash" ? (
                  <>
                    <Txt variant="subheadline">
                      Sharing points: {sharingText(p.household_sharing)}
                    </Txt>
                    {p.household_sharing?.conditions ? (
                      <Txt variant="footnote" color="secondaryLabel">
                        {p.household_sharing.conditions}
                      </Txt>
                    ) : null}
                    {p.household_sharing ? <Sources sharing={p.household_sharing} /> : null}
                  </>
                ) : null}
              </View>
            }
          />
        ))}
      </Section>

      <Section title="Pooling in effect">
        {data.links.length === 0 ? (
          <Row title="None of your cards pool points right now." />
        ) : (
          data.links.map((l) => (
            <Row
              key={l.card.id}
              icon={{ ios: "link", android: "link" }}
              iconColor={colors.success}
              title={`${l.card.name} earns ${l.into_program.name}`}
              subtitle={
                <View style={styles.programText}>
                  <Txt variant="subheadline" color="secondaryLabel">
                    Instead of {l.from_program.name}, thanks to{" "}
                    {l.via.map((v) => `${v.name} (${v.member})`).join(" or ")}.
                  </Txt>
                  {l.household ? <Badge label="Household link" tone="tint" /> : null}
                </View>
              }
            />
          ))
        )}
      </Section>

      <Section title="Pooling you could unlock">
        {data.opportunities.length === 0 ? (
          <Row title="No pooling left to unlock." />
        ) : (
          data.opportunities.flatMap((o) => {
            const first = o.needs_any[0];
            const needs = o.needs_any.map((c) => c.name).join(" or ");
            return [
              <Row
                key={`${o.card.id}-${o.into_program.slug}`}
                icon={{ ios: "sparkles", android: "auto_awesome" }}
                iconColor={colors.tint}
                title={`${formatUsd(o.extra_cents)} a year more`}
                subtitle={`Adding ${needs}${o.household_ok ? " (yours or a household member's)" : ""} would make your ${o.card.name} earn ${o.into_program.name}, from pooling alone.`}
                accessory={first ? "chevron" : undefined}
                accessibilityHint={first ? `Opens ${first.name}` : undefined}
                onPress={
                  first
                    ? () => {
                        router.push(`/card/${first.slug}`);
                      }
                    : undefined
                }
              />,
              first ? (
                <Row
                  key={`${o.card.id}-${o.into_program.slug}-compare`}
                  title={`Compare ${first.name} with my cards`}
                  onPress={() => {
                    router.push(toAppHref(compareHref(first.slug)));
                  }}
                />
              ) : null,
            ];
          })
        )}
      </Section>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: SPACE.lg },
  heading: { gap: SPACE.xs, paddingHorizontal: SPACE.xs },
  programText: { gap: 2 },
  sources: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.sm },
});
