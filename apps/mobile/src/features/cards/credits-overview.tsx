/** Statement credits across open cards, soonest reset first (web: CreditsOverview). */
import { unwrap } from "@rp/api-client";
import { formatDate, formatUsd } from "@rp/shared/format";
import { daysText, percentOf } from "@rp/shared/trackers";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";

import { api } from "@/lib/api";
import { CREDITS_KEY } from "@/lib/keys";
import { Badge, Meter } from "@/ui/badge";
import { Row, Section } from "@/ui/list";
import { EmptyState, QueryView } from "@/ui/states";
import { Txt } from "@/ui/text";
import { SPACE } from "@/ui/theme";

export function CreditsOverview() {
  const router = useRouter();
  const query = useQuery({
    queryKey: [...CREDITS_KEY, "overview"],
    queryFn: () => unwrap(api.GET("/api/v1/credits")),
  });
  return (
    <QueryView query={query}>
      {(data) =>
        data.items.length === 0 ? (
          <EmptyState
            icon={{ ios: "ticket", android: "confirmation_number" }}
            title="No credits to track"
            message="Statement credits (like a monthly dining or travel credit) show up here once you add a card that has them. Mark what you use so nothing resets unused."
          />
        ) : (
          <View style={styles.stack}>
            {data.left_soon_cents > 0 ? (
              <Section kind="content">
                <View style={styles.notice}>
                  <Txt variant="headline" color="warning">
                    Use it or lose it
                  </Txt>
                  <Txt variant="subheadline">
                    {formatUsd(data.left_soon_cents)} in credits resets in the next two weeks.
                  </Txt>
                </View>
              </Section>
            ) : null}
            <Section
              title="Statement credits"
              footer="Soonest reset first. Credits left unused when a period ends count as missed value."
            >
              {data.items.map((i) => {
                const cardName = i.card.nickname ?? i.card.name;
                const left = i.locked
                  ? "Locked"
                  : `${formatUsd(i.left_cents)} of ${formatUsd(i.amount_cents)} left`;
                const resets = `Resets ${daysText(i.days_until_reset)} (${formatDate(i.next_reset)})`;
                return (
                  <Row
                    key={`${i.card.id}-${i.key}`}
                    leading={<View style={[styles.swatch, { backgroundColor: i.card.color }]} />}
                    title={i.name}
                    subtitle={
                      <View style={styles.sub}>
                        <Txt variant="subheadline" color="secondaryLabel">
                          {cardName}
                        </Txt>
                        {i.locked ? null : (
                          <Meter
                            value={percentOf(i.used_cents, i.amount_cents)}
                            label={`${i.name} used`}
                            tone={i.resets_soon ? "warning" : "tint"}
                          />
                        )}
                        <View style={styles.badges}>
                          <Txt variant="footnote" numeric>
                            {left}
                          </Txt>
                          <Badge label={resets} tone={i.resets_soon ? "warning" : "neutral"} />
                        </View>
                      </View>
                    }
                    accessory="chevron"
                    accessibilityLabel={`${i.name}, ${cardName}. ${left}. ${resets}.`}
                    accessibilityHint="Opens the card's credits to mark what you used"
                    onPress={() => {
                      router.push(`/wallet/${i.card.id}?tab=credits`);
                    }}
                  />
                );
              })}
            </Section>
          </View>
        )
      }
    </QueryView>
  );
}

const styles = StyleSheet.create({
  stack: { gap: SPACE.xxl },
  notice: { gap: SPACE.xs },
  swatch: { width: 8, alignSelf: "stretch", borderRadius: 4 },
  sub: { gap: SPACE.sm, marginTop: 2 },
  badges: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.sm },
});
