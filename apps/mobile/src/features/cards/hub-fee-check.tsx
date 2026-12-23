/** Does the card earn its annual fee? (web: FeeCheckView) */
import { unwrap, type components } from "@rp/api-client";
import { formatDate, formatUsd } from "@rp/shared/format";
import { signedUsd } from "@rp/shared/trackers";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";

import { Reasons } from "@/features/plan/controls";
import { api } from "@/lib/api";
import { feeKey } from "@/lib/keys";
import { Badge } from "@/ui/badge";
import { Row, Section } from "@/ui/list";
import { QueryView } from "@/ui/states";
import { Stat, StatRow } from "@/ui/stat";
import { Txt } from "@/ui/text";
import { SPACE } from "@/ui/theme";

type FeeWindow = components["schemas"]["FeeWindowOut"];

function Window({ title, w }: { title: string; w: FeeWindow }) {
  const rows: [string, number][] = [
    ["Rewards earned on this card", w.rewards_cents],
    ["Beyond your other cards", w.marginal_rewards_cents],
    ["Credits used", w.credits_cents],
    ["Awards (free nights and similar)", w.awards_cents],
    ["Annual fee", -w.fee_cents],
  ];
  return (
    <Section title={title} footer={`${formatDate(w.start)} to ${formatDate(w.end)}`}>
      {rows.map(([label, cents]) => (
        <Row key={label} title={label} detail={formatUsd(cents)} />
      ))}
      <Row
        title={<Txt weight="600">Net, beyond your other cards</Txt>}
        detail={
          <Txt weight="600" numeric color={w.net_cents < 0 ? "destructive" : "success"}>
            {signedUsd(w.net_cents, formatUsd)}
          </Txt>
        }
        accessibilityLabel={`Net, beyond your other cards: ${signedUsd(w.net_cents, formatUsd)}`}
      />
      <Row title="Net, simple (all rewards)" detail={signedUsd(w.simple_net_cents, formatUsd)} />
    </Section>
  );
}

export function HubFeeCheck({ id }: { id: string }) {
  const router = useRouter();
  const query = useQuery({
    queryKey: feeKey(id),
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/cards/{user_card_id}/fee-check", {
          params: { path: { user_card_id: id } },
        }),
      ),
  });
  return (
    <QueryView query={query}>
      {(data) => (
        <>
          <Section kind="content">
            <View style={styles.verdict}>
              <Badge
                label={data.earns_its_fee ? "Earns its fee" : "Doesn't earn its fee"}
                tone={data.earns_its_fee ? "success" : "destructive"}
              />
              <Txt variant="title3" accessibilityRole="header">
                {data.next_fee_date
                  ? `Next fee: ${formatUsd(data.next_fee_cents)} on ${formatDate(data.next_fee_date)}`
                  : "No more fees"}
              </Txt>
              <Txt variant="footnote" color="secondaryLabel">
                Over the last 12 months, counting only what this card added beyond your other cards,
                plus credits you marked as used.
              </Txt>
            </View>
            <Reasons lines={data.reasons} />
          </Section>
          <StatRow>
            <Stat
              label="Last 12 months"
              value={signedUsd(data.trailing_12_months.net_cents, formatUsd)}
              color={data.trailing_12_months.net_cents < 0 ? "destructive" : "success"}
              note="net, beyond your other cards"
            />
            <Stat
              label="This cardmember year"
              value={signedUsd(data.cardmember_year.net_cents, formatUsd)}
              color={data.cardmember_year.net_cents < 0 ? "destructive" : "success"}
              note="net so far"
            />
          </StatRow>
          <Window title="Last 12 months (next fee)" w={data.trailing_12_months} />
          <Window title="This cardmember year" w={data.cardmember_year} />
          <Section
            title="Downgrade options"
            footer="Product changes the issuer offers for this card, best first. Switch before the next fee posts."
          >
            {data.downgrades.length === 0 ? (
              <Row title="We don't know of a product change for this card." />
            ) : (
              data.downgrades.map((d) => (
                <Row
                  key={d.slug}
                  leading={<View style={[styles.swatch, { backgroundColor: d.color }]} />}
                  title={d.name}
                  subtitle={
                    <View style={styles.sub}>
                      <Badge
                        label={`${signedUsd(d.gain_cents, formatUsd)} a year vs. keeping`}
                        tone={d.gain_cents > 0 ? "success" : "neutral"}
                      />
                      <Reasons lines={d.reasons} />
                      {d.notes ? (
                        <Txt variant="footnote" color="secondaryLabel">
                          {d.notes}
                        </Txt>
                      ) : null}
                    </View>
                  }
                  accessory="chevron"
                  onPress={() => {
                    router.push(`/card/${d.slug}`);
                  }}
                />
              ))
            )}
          </Section>
        </>
      )}
    </QueryView>
  );
}

const styles = StyleSheet.create({
  verdict: { gap: SPACE.sm },
  swatch: { width: 8, alignSelf: "stretch", borderRadius: 4 },
  sub: { gap: SPACE.sm, marginTop: SPACE.xs },
});
