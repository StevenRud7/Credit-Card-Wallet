/**
 * Home: what your cards earned and missed, what needs doing soon, and which card to use.
 * Mirrors the web Overview with native patterns: large title, inset grouped sections, a
 * native segmented period picker, pull to refresh, and the account button in the toolbar.
 */
import { unwrap, type components } from "@rp/api-client";
import { formatDate, formatUsd, todayIso } from "@rp/shared/format";
import {
  activationAlerts,
  bonusAlerts,
  bonusCandidates,
  cardPicks,
  creditAlerts,
  isEstablished,
  onboardingSteps,
  sortAlerts,
  type Alert,
} from "@rp/shared/overview";
import { capturePercent, rangeFor, type RangePreset } from "@rp/shared/rewards";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { CardArt } from "@/components/card-art";
import { RewardsChart } from "@/features/home/rewards-chart";
import { api } from "@/lib/api";
import {
  bonusKey,
  COVERAGE_KEY,
  CREDITS_KEY,
  PLANNER_KEY,
  REWARDS_KEY,
  TX_KEY,
  WALLET_KEY,
} from "@/lib/keys";
import { toAppHref } from "@/lib/links";
import { Button } from "@/ui/button";
import { Row, Section } from "@/ui/list";
import { Screen } from "@/ui/screen";
import { Segmented } from "@/ui/segmented";
import { Stat, StatRow } from "@/ui/stat";
import { ErrorState, Loading } from "@/ui/states";
import { Txt } from "@/ui/text";
import { useTheme } from "@/ui/theme";

type Coverage = components["schemas"]["CoverageResponse"];
type WalletCard = components["schemas"]["WalletCard"];

const RANGES: { value: RangePreset; label: string }[] = [
  { value: "month", label: "Month" },
  { value: "6m", label: "6M" },
  { value: "12m", label: "12M" },
  { value: "ytd", label: "YTD" },
];
const RANGE_TEXT: Record<RangePreset, string> = {
  month: "this month",
  "6m": "the last 6 months",
  "12m": "the last 12 months",
  ytd: "this year",
};

function useAlerts(cards: WalletCard[] | undefined): Alert[] {
  const today = todayIso();
  const credits = useQuery({
    queryKey: [...CREDITS_KEY, "overview"],
    queryFn: () => unwrap(api.GET("/api/v1/credits")),
    enabled: (cards?.length ?? 0) > 0,
  });
  const recent = cards ? bonusCandidates(cards, today) : [];
  const bonuses = useQueries({
    queries: recent.map((c) => ({
      queryKey: bonusKey(c.id),
      queryFn: () =>
        unwrap(
          api.GET("/api/v1/cards/{user_card_id}/signup-bonus", {
            params: { path: { user_card_id: c.id } },
          }),
        ),
    })),
  });
  return sortAlerts([
    ...activationAlerts(cards ?? [], today),
    ...creditAlerts(credits.data?.items ?? []),
    ...bonusAlerts(bonuses.flatMap((b) => (b.data ? [b.data] : []))),
  ]);
}

function Alerts({ alerts }: { alerts: Alert[] }) {
  const router = useRouter();
  const { colors } = useTheme();
  if (alerts.length === 0) return null;
  return (
    <Section title="Coming up" prominent>
      {alerts.slice(0, 5).map((a) => (
        <Row
          key={a.id}
          icon={
            a.tone === "warn"
              ? { ios: "exclamationmark", android: "priority_high" }
              : { ios: "calendar", android: "event" }
          }
          iconColor={a.tone === "warn" ? colors.warning : colors.tint}
          title={a.title}
          subtitle={a.detail}
          accessory="chevron"
          accessibilityHint={a.cta}
          onPress={() => {
            router.push(toAppHref(a.href));
          }}
        />
      ))}
    </Section>
  );
}

function UseTheseCards({ coverage }: { coverage: Coverage }) {
  const router = useRouter();
  const picks = cardPicks(coverage);
  if (picks.length === 0) return null;
  const cards = new Map(coverage.cards.map((c) => [c.id, c]));
  return (
    <Section
      title="Use these cards"
      prominent
      action={
        <Button
          title="All"
          variant="plain"
          size="small"
          onPress={() => {
            router.push("/search");
          }}
        />
      }
      footer={
        coverage.top.length > 0
          ? "The best card where you spend the most."
          : "The best card in common categories. Log spending to tailor this."
      }
    >
      {picks.map((p) => {
        const card = cards.get(p.userCardId);
        return (
          <Row
            key={p.categorySlug}
            leading={
              card ? (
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
              ) : null
            }
            title={p.categoryName}
            subtitle={p.cardName}
            detail={`${p.centsPerDollar}¢ per $1`}
            accessory="chevron"
            onPress={() => {
              router.push(`/wallet/${p.userCardId}`);
            }}
          />
        );
      })}
    </Section>
  );
}

function GetStarted({
  cardCount,
  transactionCount,
  coverage,
}: {
  cardCount: number;
  transactionCount: number;
  coverage: Coverage | undefined;
}) {
  const router = useRouter();
  const { colors } = useTheme();
  const profile = useQuery({
    queryKey: [...PLANNER_KEY, "profile", "overview"],
    queryFn: () => unwrap(api.GET("/api/v1/planner/profile")),
  });
  const applications = useQuery({
    queryKey: [...PLANNER_KEY, "applications", "overview"],
    queryFn: () => unwrap(api.GET("/api/v1/planner/applications")),
  });
  const steps = onboardingSteps({
    cardCount,
    transactionCount,
    coverageReady: (coverage?.categories ?? []).some((c) => c.spend_cents > 0),
    planStarted: Boolean(profile.data?.saved) || (applications.data?.applications.length ?? 0) > 0,
  });
  const done = steps.filter((s) => s.done).length;
  return (
    <Section
      title="Get started"
      prominent
      footer={`${done} of ${steps.length} done. No bank links and no card numbers, ever.`}
    >
      {steps.map((s) => (
        <Row
          key={s.id}
          icon={
            s.done
              ? { ios: "checkmark", android: "check" }
              : { ios: "circle", android: "radio_button_unchecked" }
          }
          iconColor={s.done ? colors.success : colors.tertiaryLabel}
          title={s.title}
          subtitle={s.description}
          accessory="chevron"
          accessibilityLabel={`${s.title}${s.done ? ", done" : ""}`}
          onPress={() => {
            router.push(toAppHref(s.href));
          }}
        />
      ))}
    </Section>
  );
}

function Misses({ range }: { range: { from?: string; to?: string } }) {
  const missed = useQuery({
    queryKey: [...REWARDS_KEY, "missed", range],
    queryFn: () =>
      unwrap(api.GET("/api/v1/rewards/missed", { params: { query: { ...range, limit: 5 } } })),
  });
  const items = missed.data?.items ?? [];
  if (items.length === 0) return null;
  return (
    <Section
      title="Biggest misses"
      prominent
      footer="Each one compares the card you used with the best card you had."
    >
      {items.map((m) => (
        <Row
          key={m.transaction_id}
          title={m.merchant}
          subtitle={`${formatDate(m.occurred_on)} · ${m.card?.name ?? "No card"} → ${m.best_card?.name ?? "best card"}`}
          detail={`−${formatUsd(m.missed_cents)}`}
          accessibilityLabel={`${m.merchant}, ${formatDate(m.occurred_on)}. Used ${m.card?.name ?? "no card"}; ${m.best_card?.name ?? "the best card"} would have earned ${formatUsd(m.missed_cents)} more.`}
        />
      ))}
    </Section>
  );
}

export function HomeScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [preset, setPreset] = useState<RangePreset>("6m");
  const range = rangeFor(preset, todayIso());
  const wallet = useQuery({
    queryKey: WALLET_KEY,
    queryFn: () => unwrap(api.GET("/api/v1/wallet/cards")),
  });
  const txCount = useQuery({
    queryKey: [...TX_KEY, "count"],
    queryFn: () => unwrap(api.GET("/api/v1/transactions", { params: { query: { limit: 1 } } })),
  });
  const cardCount = wallet.data?.cards.length ?? 0;
  const coverage = useQuery({
    queryKey: COVERAGE_KEY,
    queryFn: () => unwrap(api.GET("/api/v1/rewards/coverage")),
    enabled: cardCount > 0,
  });
  const transactionCount = txCount.data?.total_count ?? 0;
  const established = isEstablished({ cardCount, transactionCount });
  const summary = useQuery({
    queryKey: [...REWARDS_KEY, "summary", "month", range],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/rewards/summary", { params: { query: { ...range, group_by: "month" } } }),
      ),
    enabled: established,
    placeholderData: (previous) => previous,
  });
  const alerts = useAlerts(wallet.data?.cards);

  const toolbar = (
    <Stack.Toolbar placement="right">
      <Stack.Toolbar.Button
        icon="person.crop.circle"
        accessibilityLabel="Account and settings"
        onPress={() => {
          router.push("/settings");
        }}
      />
    </Stack.Toolbar>
  );

  if (wallet.isPending || txCount.isPending) {
    return (
      <>
        {toolbar}
        <Screen>
          <Loading label="Loading your overview" />
        </Screen>
      </>
    );
  }
  const failed = wallet.error ?? txCount.error;
  if (failed) {
    return (
      <>
        {toolbar}
        <Screen>
          <ErrorState
            error={failed}
            onRetry={() => {
              void wallet.refetch();
              void txCount.refetch();
            }}
          />
        </Screen>
      </>
    );
  }

  const s = summary.data;
  const captured = s ? capturePercent(s.totals.earned_cents, s.totals.optimal_cents) : null;
  return (
    <>
      {toolbar}
      <Screen disclaimer onRefresh={() => queryClient.invalidateQueries()}>
        {established ? (
          <View style={styles.block}>
            <Segmented label="Period" options={RANGES} value={preset} onChange={setPreset} />
            {s ? (
              <>
                <StatRow>
                  <Stat
                    label="Earned"
                    value={formatUsd(s.totals.earned_cents)}
                    color="success"
                    note={`on ${formatUsd(s.totals.spend_cents)} spent`}
                  />
                  <Stat
                    label="Missed"
                    value={formatUsd(s.totals.missed_cents)}
                    color={s.totals.missed_cents > 0 ? "warning" : "label"}
                    note="vs. your best card"
                  />
                </StatRow>
                <StatRow>
                  <Stat
                    label="Captured"
                    value={captured == null ? "None yet" : `${captured}%`}
                    note="of what you could earn"
                  />
                  <Stat
                    label="Unused credits"
                    value={formatUsd(s.unused_credits_cents)}
                    color={s.unused_credits_cents > 0 ? "warning" : "label"}
                    note="reset if unused"
                  />
                </StatRow>
                {s.unknown_card_count > 0 ? (
                  <Txt variant="footnote" color="secondaryLabel">
                    {s.unknown_card_count} purchase{s.unknown_card_count === 1 ? " has" : "s have"}{" "}
                    no card recorded, so {s.unknown_card_count === 1 ? "it earns" : "they earn"}{" "}
                    nothing here.
                  </Txt>
                ) : null}
              </>
            ) : summary.isError ? (
              <ErrorState error={summary.error} onRetry={() => void summary.refetch()} />
            ) : (
              <Loading label="Loading your rewards" />
            )}
          </View>
        ) : (
          <GetStarted
            cardCount={cardCount}
            transactionCount={transactionCount}
            coverage={coverage.data}
          />
        )}
        <Alerts alerts={alerts} />
        {established && s && s.totals.transaction_count > 0 ? (
          <Section
            title="Earned vs. missed"
            prominent
            kind="content"
            footer={`${formatDate(s.date_from)} to ${formatDate(s.date_to)}, at your point values.`}
          >
            <RewardsChart groups={s.groups} />
          </Section>
        ) : established && s ? (
          <Section kind="content">
            <Txt variant="subheadline" color="secondaryLabel">
              No spending in {RANGE_TEXT[preset]}. Pick a longer period, or log a purchase.
            </Txt>
            <Button
              title="Log spending"
              variant="tinted"
              icon={{ ios: "plus", android: "add" }}
              onPress={() => {
                router.push("/add-spending");
              }}
            />
          </Section>
        ) : null}
        {coverage.data ? <UseTheseCards coverage={coverage.data} /> : null}
        {established ? <Misses range={range} /> : null}
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  block: { gap: 12 },
  thumb: { width: 48 },
});
