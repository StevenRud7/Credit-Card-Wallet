/**
 * Sign-up bonus tracker (web: BonusTrackerView): minimum-spend progress, days left, pace
 * and projection, plus a first-year rewards match. A match-only offer has no spend meter.
 */
import { unwrap, type components } from "@rp/api-client";
import { centsToInput, formatDate, formatUsd, parseDollarsToCents } from "@rp/shared/format";
import { BONUS_STATUS_LABEL, percentOf } from "@rp/shared/trackers";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, StyleSheet, View } from "react-native";

import { Facts, FormSheet, InlineError, OptionalDateRow } from "@/features/cards/form";
import { Reasons } from "@/features/plan/controls";
import { api } from "@/lib/api";
import { bonusKey } from "@/lib/keys";
import { Badge, Meter } from "@/ui/badge";
import { Field } from "@/ui/field";
import { haptic } from "@/ui/haptics";
import { Row, Section } from "@/ui/list";
import { errorMessage, QueryView } from "@/ui/states";
import { Txt } from "@/ui/text";
import { SPACE } from "@/ui/theme";

type Bonus = components["schemas"]["SignupBonusResponse"];
type BonusIn = components["schemas"]["SignupBonusIn"];

function optionalCents(text: string): number | null | "bad" {
  const t = text.trim();
  if (!t) return null;
  return parseDollarsToCents(t) ?? "bad";
}

function BonusSheet({ id, data, onClose }: { id: string; data: Bonus; onClose: () => void }) {
  const queryClient = useQueryClient();
  const mine = data.offer?.source === "yours" ? data.offer : null;
  const start = {
    minSpend: mine ? centsToInput(mine.min_spend_cents) : "",
    points: mine?.reward_points ? String(mine.reward_points) : "",
    cash: mine?.reward_cents ? centsToInput(mine.reward_cents) : "",
    startedOn: mine ? mine.started_on : null,
    deadlineOn: mine ? mine.deadline_on : null,
  };
  const [form, setForm] = useState(start);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (body: BonusIn) =>
      unwrap(
        api.PUT("/api/v1/cards/{user_card_id}/signup-bonus", {
          params: { path: { user_card_id: id } },
          body,
        }),
      ),
    onSuccess: (result) => {
      haptic.success();
      queryClient.setQueryData(bonusKey(id), result);
      onClose();
    },
    onError: (e) => {
      haptic.error();
      setError(errorMessage(e));
    },
  });
  const submit = () => {
    const minSpend = optionalCents(form.minSpend);
    const cash = optionalCents(form.cash);
    const pointsText = form.points.replaceAll(",", "").trim();
    const points = pointsText ? Number(pointsText) : null;
    if (minSpend === "bad" || cash === "bad") {
      setError("Enter amounts like 4000 or 4,000.00.");
      return;
    }
    if (points !== null && (!Number.isSafeInteger(points) || points <= 0)) {
      setError("Enter the points as a whole number.");
      return;
    }
    if (points !== null && cash !== null) {
      setError("Enter the bonus in points or in dollars, not both.");
      return;
    }
    setError(null);
    save.mutate({
      min_spend_cents: minSpend,
      reward_points: points,
      reward_cents: cash,
      started_on: form.startedOn,
      deadline_on: form.deadlineOn,
      received_on: data.received_on,
    });
  };
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
  };
  return (
    <FormSheet
      visible
      title={data.tracked ? "Edit offer" : "Track with my offer"}
      saveLabel={data.tracked ? "Save" : "Start tracking"}
      onClose={onClose}
      dirty={JSON.stringify(form) !== JSON.stringify(start)}
      saving={save.isPending}
      onSave={submit}
    >
      <Txt variant="subheadline" color="secondaryLabel">
        Got a targeted offer? Enter its terms. Leave a field blank to use the public offer
        {data.catalog_offer ? "" : " (we don't have one for this card, so fill them all in)"}.
      </Txt>
      <Section title="The offer">
        <Field
          label="Minimum spend ($)"
          value={form.minSpend}
          placeholder={data.catalog_offer ? centsToInput(data.catalog_offer.min_spend_cents) : ""}
          keyboardType="decimal-pad"
          inputMode="decimal"
          onChangeText={(t) => {
            set("minSpend", t);
          }}
        />
        <Field
          label="Bonus points"
          value={form.points}
          keyboardType="number-pad"
          inputMode="numeric"
          onChangeText={(t) => {
            set("points", t);
          }}
        />
        <Field
          label="Or cash bonus ($)"
          value={form.cash}
          keyboardType="decimal-pad"
          inputMode="decimal"
          onChangeText={(t) => {
            set("cash", t);
          }}
        />
      </Section>
      <Section title="Window" footer="The start defaults to the day you opened the card.">
        <OptionalDateRow
          label="Start"
          placeholder="Open date"
          value={form.startedOn}
          onChange={(iso) => {
            set("startedOn", iso);
          }}
        />
        <OptionalDateRow
          label="Last day to reach the minimum"
          placeholder="Offer's window"
          value={form.deadlineOn}
          min={form.startedOn ?? undefined}
          onChange={(iso) => {
            set("deadlineOn", iso);
          }}
        />
      </Section>
      <InlineError message={error} />
    </FormSheet>
  );
}

function Progress({ data }: { data: Bonus }) {
  const p = data.progress;
  const offer = data.offer;
  if (!p || !offer) return null;
  const hasFixed = offer.reward_points != null || offer.reward_cents != null;
  const reward =
    offer.reward_points != null
      ? `${offer.reward_points.toLocaleString("en-US")} ${offer.program ?? "points"}`
      : formatUsd(offer.reward_cents ?? 0);
  const match = offer.match_multiplier != null && p.match_ends_on != null;
  const matchHow =
    offer.match_multiplier === "1" ? "dollar for dollar" : `at ${offer.match_multiplier ?? ""}x`;
  const status = data.received_on ? "Received" : BONUS_STATUS_LABEL[p.status];
  const risky = p.status === "at_risk" || p.status === "missed";
  const description = [
    hasFixed
      ? `Spend ${formatUsd(offer.min_spend_cents)} from ${formatDate(offer.started_on)} through ${formatDate(offer.deadline_on)}.`
      : "",
    match
      ? `Everything you earn on this card through ${formatDate(p.match_ends_on ?? "")} is matched ${matchHow}, paid after that.`
      : "",
    data.received_on ? `Received on ${formatDate(data.received_on)}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <Section kind="content">
      <View style={styles.head}>
        <View style={styles.badges}>
          {hasFixed ? (
            <Badge
              label={status}
              tone={data.received_on || p.status === "met" ? "success" : risky ? "warning" : "tint"}
            />
          ) : null}
          {offer.source === "yours" ? <Badge label="Your offer" /> : null}
        </View>
        <Txt variant="title3" accessibilityRole="header">
          {hasFixed
            ? `${reward}${match ? " + rewards match" : ""}`
            : `Rewards match: ${formatUsd(p.match_cents)} so far`}
        </Txt>
        {hasFixed ? (
          <Txt variant="subheadline" color="secondaryLabel">
            Worth about {formatUsd(p.value_cents)}
          </Txt>
        ) : null}
        <Txt variant="footnote" color="secondaryLabel">
          {description}
        </Txt>
      </View>
      {hasFixed ? (
        <>
          <View style={styles.meter}>
            <View style={styles.meterText}>
              <Txt variant="subheadline" numeric>
                {formatUsd(p.progress_cents)} spent
              </Txt>
              <Txt variant="subheadline" numeric color="secondaryLabel">
                {formatUsd(p.remaining_cents)} to go
              </Txt>
            </View>
            <Meter
              value={percentOf(p.progress_cents, offer.min_spend_cents)}
              label={`Minimum spend progress: ${formatUsd(p.progress_cents)} of ${formatUsd(offer.min_spend_cents)}`}
              tone={p.status === "met" ? "success" : risky ? "warning" : "tint"}
            />
          </View>
          <Facts
            rows={[
              ["Days left", String(p.days_left)],
              [
                "Needed",
                `${formatUsd(p.required_monthly_cents)} a month (${formatUsd(p.required_daily_cents)} a day)`,
              ],
              ["Your usual pace", `${formatUsd(p.average_monthly_cents)} a month`],
              ["Projected by the deadline", formatUsd(p.projected_cents)],
            ]}
          />
        </>
      ) : null}
      {match ? (
        <Facts
          rows={[
            ["Rewards earned so far", formatUsd(p.match_earned_cents)],
            ["Match so far", formatUsd(p.match_cents)],
            ["Match period ends", formatDate(p.match_ends_on ?? "")],
          ]}
        />
      ) : null}
      <Reasons lines={p.reasons} />
    </Section>
  );
}

export function HubBonus({ id }: { id: string }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const query = useQuery({
    queryKey: bonusKey(id),
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/cards/{user_card_id}/signup-bonus", {
          params: { path: { user_card_id: id } },
        }),
      ),
  });
  const received = useMutation({
    mutationFn: (data: Bonus) =>
      unwrap(
        api.PUT("/api/v1/cards/{user_card_id}/signup-bonus", {
          params: { path: { user_card_id: id } },
          body: {
            ...(data.offer?.source === "yours"
              ? {
                  min_spend_cents: data.offer.min_spend_cents,
                  reward_points: data.offer.reward_points,
                  reward_cents: data.offer.reward_cents,
                  started_on: data.offer.started_on,
                  deadline_on: data.offer.deadline_on,
                }
              : {}),
            received_on: data.received_on ? null : data.as_of,
          },
        }),
      ),
    onSuccess: (result) => {
      haptic.success();
      queryClient.setQueryData(bonusKey(id), result);
    },
    onError: () => {
      haptic.error();
    },
  });
  const stop = useMutation({
    mutationFn: () =>
      unwrap(
        api.DELETE("/api/v1/cards/{user_card_id}/signup-bonus", {
          params: { path: { user_card_id: id } },
        }),
      ),
    onSuccess: async () => {
      haptic.success();
      await queryClient.invalidateQueries({ queryKey: bonusKey(id) });
    },
  });
  return (
    <QueryView query={query}>
      {(data) => (
        <>
          <Txt variant="subheadline" color="secondaryLabel">
            Net purchases on this card count toward the minimum; refunds take them back.
          </Txt>
          {data.offer ? (
            <Progress data={data} />
          ) : (
            <Section kind="content">
              <Txt variant="subheadline">
                We don&apos;t have a sign-up offer on record for this card. Enter yours to track it.
              </Txt>
            </Section>
          )}
          <Section>
            <Row
              title={data.tracked ? "Edit offer" : "Track with my offer"}
              onPress={() => {
                setEditing(true);
              }}
            />
            {data.offer ? (
              <Row
                title={data.received_on ? "Not received yet" : "Mark bonus received"}
                disabled={received.isPending}
                onPress={() => {
                  received.mutate(data);
                }}
              />
            ) : null}
            {data.tracked ? (
              <Row
                title="Stop tracking"
                destructive
                disabled={stop.isPending}
                onPress={() => {
                  Alert.alert(
                    "Stop tracking this bonus?",
                    "Your offer's terms are removed. The public offer, if any, still shows.",
                    [
                      { text: "Keep tracking", style: "cancel" },
                      {
                        text: "Stop tracking",
                        style: "destructive",
                        onPress: () => {
                          stop.mutate();
                        },
                      },
                    ],
                  );
                }}
              />
            ) : null}
          </Section>
          {received.error || stop.error ? (
            <InlineError message={errorMessage(received.error ?? stop.error)} />
          ) : null}
          {editing ? (
            <BonusSheet
              id={id}
              data={data}
              onClose={() => {
                setEditing(false);
              }}
            />
          ) : null}
        </>
      )}
    </QueryView>
  );
}

const styles = StyleSheet.create({
  head: { gap: SPACE.xs },
  badges: { flexDirection: "row", gap: SPACE.xs, flexWrap: "wrap" },
  meter: { gap: SPACE.sm },
  meterText: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    columnGap: SPACE.md,
  },
});
