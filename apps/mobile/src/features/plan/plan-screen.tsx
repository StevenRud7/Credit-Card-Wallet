/**
 * Plan: which card to get next and when (the web's Recommended tab), each member's 5/24
 * standing, the loan pause, and the tools (Compare, What if, Browse, Applications,
 * Planner settings). Every recommendation shows its reasons.
 */
import { basisText } from "@rp/shared/compare";
import { formatDate, formatUsd } from "@rp/shared/format";
import {
  HOUSEHOLD_KEY,
  MONTH_STATUS_LABEL,
  PLANNER_KEY,
  RULE_STATUS_LABEL,
  monthLabel,
  newCardsText,
  notNow,
  picks,
  type Plan,
  type PlanCandidate,
  type PlanMonth,
} from "@rp/shared/planner";
import { useQueryClient } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, View, type ColorValue } from "react-native";

import { CardArt } from "@/components/card-art";
import { OptionRow, Reasons } from "@/features/plan/controls";
import {
  planHref,
  useApplicationsCount,
  useCatalogCards,
  useHouseholdMembers,
  usePlan,
} from "@/features/plan/data";
import { fiveTwentyFour, pauseTitle } from "@/features/plan/logic";
import { useMemberOptions } from "@/features/plan/spending-controls";
import { Badge, type Tone } from "@/ui/badge";
import { Button } from "@/ui/button";
import { LastVerified } from "@/ui/disclaimer";
import { Icon } from "@/ui/icon";
import { Row, Section } from "@/ui/list";
import { Screen } from "@/ui/screen";
import { Segmented } from "@/ui/segmented";
import { Stat, StatRow } from "@/ui/stat";
import { EmptyState, ErrorState, Loading } from "@/ui/states";
import { Txt } from "@/ui/text";
import { RADIUS, SPACE, useTheme } from "@/ui/theme";

const MONTHS = [
  { value: "12", label: "12 months" },
  { value: "24", label: "24 months" },
] as const;

const MONTH_TONE: Record<PlanMonth["status"], Tone> = {
  pick: "tint",
  no_pick: "neutral",
  spacing: "neutral",
  yearly_limit: "neutral",
  loan_pause: "warning",
};

const RULE_TONE: Record<PlanCandidate["status"], Tone> = {
  allowed: "success",
  bonus_ineligible: "warning",
  blocked: "destructive",
};

const NOT_NOW_LIMIT = 4;

const SPEND_NOTE: Record<Plan["spending_basis"]["source"], string> = {
  transactions: "a year, from your spending",
  blended: "a year, yours plus typical",
  typical: "a year, typical household",
  profile: "a year, from your budget",
};

function one(value: string | string[] | undefined): string {
  return typeof value === "string" ? value : "";
}

function Summary({ plan }: { plan: Plan }) {
  const router = useRouter();
  const { colors } = useTheme();
  const status = fiveTwentyFour(plan.new_cards_24);
  return (
    <View style={styles.block}>
      <StatRow>
        <Stat
          label="New cards"
          value={String(plan.new_cards_24)}
          note="in the last 24 months"
          color={status.tone === "warning" ? "warning" : "label"}
        >
          <View style={styles.statBadge}>
            <Badge label={status.label} tone={status.tone} />
          </View>
        </Stat>
        <Stat
          label="Spending"
          value={formatUsd(plan.yearly_spend_cents)}
          note={SPEND_NOTE[plan.spending_basis.source]}
        />
      </StatRow>
      <Txt variant="footnote" color="secondaryLabel" style={styles.basis}>
        {basisText(plan.spending_basis)}
      </Txt>
      {plan.pause_starts_on && plan.pause_ends_on ? (
        <Section kind="content">
          <View style={styles.pauseHead}>
            <Icon
              name={{ ios: "exclamationmark.triangle.fill", android: "warning" }}
              size={20}
              color={colors.warning}
            />
            <Txt variant="headline" style={styles.flex}>
              {pauseTitle(plan.profile.loan_type)}
            </Txt>
            <Badge label="Loan pause" tone="warning" />
          </View>
          <Txt variant="subheadline" color="secondaryLabel">
            No new cards from {formatDate(plan.pause_starts_on)} to {formatDate(plan.pause_ends_on)}
            , so new accounts don&apos;t weigh on your loan application. Change it in Planner
            settings.
          </Txt>
        </Section>
      ) : null}
      {plan.notes.map((note) => (
        <Section key={note} kind="content">
          <Txt variant="subheadline">{note}</Txt>
          {plan.yearly_spend_cents === 0 ? (
            <Button
              title="Log spending"
              variant="tinted"
              size="small"
              icon={{ ios: "plus", android: "add" }}
              onPress={() => {
                router.push("/add-spending");
              }}
            />
          ) : null}
        </Section>
      ))}
    </View>
  );
}

function Picks({ plan }: { plan: Plan }) {
  const router = useRouter();
  const catalog = useCatalogCards();
  const network = new Map((catalog.data?.cards ?? []).map((c) => [c.slug, c.network]));
  const list = picks(plan);
  if (list.length === 0) {
    return (
      <Section title="Next card" prominent kind="content">
        <EmptyState
          icon={{ ios: "calendar.badge.clock", android: "event_busy" }}
          title="No card fits this plan yet"
          message="See “Why not now” below for what's holding each card back."
        />
      </Section>
    );
  }
  return (
    <View style={styles.block}>
      {list.map(({ month, pick }, i) => {
        const top = i === 0;
        const art = (
          <CardArt
            size={top ? "md" : "sm"}
            name={pick.card.name}
            issuer={pick.card.issuer}
            network={network.get(pick.card.slug) ?? ""}
            color={pick.card.color}
            annualFeeCents={pick.card.annual_fee_cents}
          />
        );
        return (
          <Section
            key={pick.card.slug}
            title={top ? "Next card" : i === 1 ? "After that" : undefined}
            prominent
            kind="content"
          >
            {top ? art : null}
            <View style={styles.pickHead}>
              {top ? null : <View style={styles.thumb}>{art}</View>}
              <View style={styles.flex}>
                <Txt variant="title3" weight="700">
                  {pick.card.name}
                </Txt>
                <Txt variant="subheadline" color="secondaryLabel">
                  First-year value about{" "}
                  <Txt variant="subheadline" weight="700" numeric>
                    {formatUsd(pick.value_cents)}
                  </Txt>
                </Txt>
              </View>
            </View>
            <View style={styles.badges}>
              {top ? <Badge label="Top pick" tone="tint" /> : null}
              <Badge label={`${monthLabel(month, "long")} · from ${formatDate(pick.apply_on)}`} />
              <LastVerified date={pick.card.last_verified_on} />
            </View>
            <Reasons title="Why" lines={pick.why} />
            <Reasons lines={pick.cautions} color="secondaryLabel" />
            <View style={styles.actions}>
              <Button
                title="Compare with my cards"
                variant={top ? "prominent" : "tinted"}
                size={top ? "regular" : "small"}
                onPress={() => {
                  router.push(planHref.compare(pick.card.slug));
                }}
              />
              <Button
                title="Card details"
                variant="plain"
                size={top ? "regular" : "small"}
                onPress={() => {
                  router.push(planHref.card(pick.card.slug));
                }}
              />
            </View>
          </Section>
        );
      })}
    </View>
  );
}

function Timeline({ plan }: { plan: Plan }) {
  const { colors } = useTheme();
  const fill: Record<Tone, ColorValue> = {
    tint: colors.tintSoft,
    warning: colors.warningSoft,
    neutral: colors.surface,
    success: colors.successSoft,
    destructive: colors.destructiveSoft,
  };
  return (
    <View style={styles.timelineWrap}>
      <Txt accessibilityRole="header" variant="title3" weight="700" style={styles.prominentHeader}>
        Timeline
      </Txt>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.timeline}
        style={styles.bleed}
      >
        {plan.months.map((m) => {
          const tone = MONTH_TONE[m.status];
          const label = MONTH_STATUS_LABEL[m.status];
          return (
            <View
              key={m.month}
              accessible
              accessibilityLabel={`${monthLabel(m.month, "long")}: ${label}${
                m.pick ? `, ${m.pick.card.name} from ${formatDate(m.pick.apply_on)}` : ""
              }`}
              style={[styles.month, { backgroundColor: fill[tone] }]}
            >
              <Txt variant="footnote" weight="600">
                {monthLabel(m.month)}
              </Txt>
              <Txt
                variant="caption1"
                color={tone === "tint" ? "tint" : tone === "warning" ? "warning" : "secondaryLabel"}
                weight="600"
              >
                {label}
              </Txt>
              {m.pick ? (
                <Txt variant="caption1" numberOfLines={3}>
                  {m.pick.card.name}
                </Txt>
              ) : null}
            </View>
          );
        })}
      </ScrollView>
      <Txt variant="footnote" color="secondaryLabel" style={styles.footer}>
        When to apply, month by month, with the gaps issuer rules and your settings need.
      </Txt>
    </View>
  );
}

function WhyNotNow({ plan }: { plan: Plan }) {
  const router = useRouter();
  const [all, setAll] = useState(false);
  const list = notNow(plan);
  if (list.length === 0) return null;
  const shown = all ? list : list.slice(0, NOT_NOW_LIMIT);
  return (
    <Section
      title="Why not now"
      prominent
      footer="Other cards, and what's holding each one back right now."
      action={
        list.length > NOT_NOW_LIMIT ? (
          <Button
            title={all ? "Show fewer" : `Show all ${list.length}`}
            variant="plain"
            size="small"
            onPress={() => {
              setAll(!all);
            }}
          />
        ) : undefined
      }
    >
      {shown.map((c) => {
        const dates = [
          c.clears_on ? `Eligible again ${formatDate(c.clears_on)}` : null,
          c.bonus_clears_on ? `Bonus eligible again ${formatDate(c.bonus_clears_on)}` : null,
        ].filter((d): d is string => d !== null);
        return (
          <Row
            key={c.card.slug}
            title={
              <View style={styles.rowText}>
                <Txt weight="600">{c.card.name}</Txt>
                <View style={styles.badges}>
                  <Badge label={RULE_STATUS_LABEL[c.status]} tone={RULE_TONE[c.status]} />
                  {c.planned_on ? <Badge label={`Planned ${formatDate(c.planned_on)}`} /> : null}
                </View>
              </View>
            }
            subtitle={
              <View style={styles.rowText}>
                <Reasons lines={c.why_not_now} />
                <Reasons lines={c.cautions} color="secondaryLabel" />
                {dates.length > 0 ? (
                  <Txt variant="footnote" color="secondaryLabel" weight="600">
                    {dates.join(" · ")}
                  </Txt>
                ) : null}
                <LastVerified date={c.card.last_verified_on} />
              </View>
            }
            accessory="chevron"
            accessibilityHint="Opens the card's details"
            onPress={() => {
              router.push(planHref.card(c.card.slug));
            }}
          />
        );
      })}
    </Section>
  );
}

function Members({ plan }: { plan: Plan }) {
  const members = useHouseholdMembers().data?.members ?? [];
  const { colors } = useTheme();
  const rows =
    members.length > 0
      ? [...members]
          .sort((a, b) => Number(b.is_primary) - Number(a.is_primary))
          .map((m) => ({
            id: m.id,
            name: m.is_primary ? `${m.name} (you)` : m.name,
            count: m.new_cards_24,
            drop: m.next_drop_on,
          }))
      : [{ id: plan.member.id, name: plan.member.name, count: plan.new_cards_24, drop: null }];
  return (
    <Section
      title={rows.length > 1 ? "Your household and 5/24" : "5/24"}
      prominent
      footer="Issuer rules like 5/24 count new cards opened in the last 24 months, from your wallet and the applications you log."
    >
      {rows.map((r) => {
        const status = fiveTwentyFour(r.count);
        const parts = [
          newCardsText(r.count),
          r.drop ? `the oldest stops counting on ${formatDate(r.drop)}` : null,
        ].filter((p): p is string => p !== null);
        return (
          <Row
            key={r.id}
            icon={{ ios: "person.fill", android: "person" }}
            iconColor={status.tone === "warning" ? colors.warning : colors.success}
            title={r.name}
            subtitle={`${parts.join(" · ")}. ${status.detail}.`}
            detail={<Badge label={status.label} tone={status.tone} />}
            accessibilityLabel={`${r.name}: ${status.label}. ${parts.join(", ")}. ${status.detail}.`}
          />
        );
      })}
    </Section>
  );
}

function Tools({ memberId, plan }: { memberId: string; plan: Plan }) {
  const router = useRouter();
  const { colors } = useTheme();
  const applications = useApplicationsCount(memberId);
  return (
    <Section title="Tools" prominent>
      <Row
        icon={{ ios: "chart.bar.xaxis", android: "bar_chart" }}
        iconColor={colors.tint}
        title="Compare cards for my spending"
        subtitle="What each card adds to your wallet"
        accessory="chevron"
        onPress={() => {
          router.push(planHref.compare());
        }}
      />
      <Row
        icon={{ ios: "wand.and.stars", android: "auto_fix_high" }}
        iconColor="#af52de"
        title="What if…"
        subtitle="Add or drop cards and see the change"
        accessory="chevron"
        onPress={() => {
          router.push(planHref.whatIf());
        }}
      />
      <Row
        icon={{ ios: "square.grid.2x2.fill", android: "grid_view" }}
        iconColor="#30b0c7"
        title="Browse all cards"
        accessory="chevron"
        onPress={() => {
          router.push(planHref.explore);
        }}
      />
      <Row
        icon={{ ios: "doc.text.fill", android: "description" }}
        iconColor="#ff9500"
        title="Applications"
        subtitle="Recent applications the rules count"
        detail={applications === null ? undefined : String(applications)}
        accessory="chevron"
        onPress={() => {
          router.push(planHref.applications(memberId));
        }}
      />
      <Row
        icon={{ ios: "slider.horizontal.3", android: "tune" }}
        iconColor="#8e8e93"
        title="Planner settings"
        subtitle={`At most ${plan.profile.max_new_per_year} a year, ${plan.profile.spacing_days} days apart`}
        accessory="chevron"
        onPress={() => {
          router.push(planHref.settings(memberId));
        }}
      />
    </Section>
  );
}

export function PlanScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{
    member?: string;
    tab?: string;
    card?: string;
    add?: string;
  }>();
  const memberId = one(params.member);
  const [months, setMonths] = useState<"12" | "24">("12");
  const plan = usePlan(memberId, months === "12" ? 12 : 24);
  const memberOptions = useMemberOptions();

  // Web links (/next?tab=compare&card=x) arrive here through toAppHref: open that tool.
  const tab = one(params.tab);
  const card = one(params.card);
  const add = one(params.add);
  useEffect(() => {
    if (!tab) return;
    router.setParams({ tab: undefined, card: undefined, add: undefined });
    if (tab === "compare") router.push(planHref.compare(card || undefined));
    else if (tab === "what-if") router.push(planHref.whatIf(add || undefined));
    else if (tab === "browse") router.push(planHref.explore);
  }, [tab, card, add, router]);

  const toolbar = (
    <Stack.Toolbar placement="right">
      <Stack.Toolbar.Button
        icon="slider.horizontal.3"
        accessibilityLabel="Planner settings"
        onPress={() => {
          router.push(planHref.settings(memberId));
        }}
      />
    </Stack.Toolbar>
  );

  const header = (
    <View style={styles.block}>
      {memberOptions.length > 0 ? (
        <Section>
          <OptionRow
            label="Plan for"
            options={memberOptions}
            value={memberId}
            onChange={(id) => {
              router.setParams({ member: id || undefined });
            }}
          />
        </Section>
      ) : null}
      <Segmented label="Months to plan" options={MONTHS} value={months} onChange={setMonths} />
    </View>
  );

  return (
    <>
      {toolbar}
      <Screen
        disclaimer="issuer"
        onRefresh={() =>
          Promise.all([
            queryClient.invalidateQueries({ queryKey: PLANNER_KEY }),
            queryClient.invalidateQueries({ queryKey: HOUSEHOLD_KEY }),
          ])
        }
      >
        {header}
        {plan.isPending ? (
          <Loading label="Planning" />
        ) : plan.isError ? (
          <ErrorState error={plan.error} onRetry={() => void plan.refetch()} />
        ) : (
          <>
            <Summary plan={plan.data} />
            <Picks plan={plan.data} />
            <Tools memberId={memberId} plan={plan.data} />
            <Timeline plan={plan.data} />
            <WhyNotNow plan={plan.data} />
            <Members plan={plan.data} />
            {plan.data.disclaimers.length > 0 ? (
              <Txt variant="caption1" color="secondaryLabel">
                {plan.data.disclaimers.join(" ")}
              </Txt>
            ) : null}
          </>
        )}
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  basis: { paddingHorizontal: SPACE.xs },
  block: { gap: SPACE.md },
  flex: { flex: 1 },
  statBadge: { marginTop: SPACE.xs },
  pauseHead: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  pickHead: { flexDirection: "row", alignItems: "center", gap: SPACE.md },
  thumb: { width: 64 },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.xs },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm, alignItems: "center" },
  timelineWrap: { gap: SPACE.sm },
  prominentHeader: { paddingHorizontal: SPACE.xs },
  bleed: { marginHorizontal: -SPACE.lg },
  timeline: { paddingHorizontal: SPACE.lg, gap: SPACE.sm },
  month: {
    width: 96,
    minHeight: 92,
    borderRadius: RADIUS.control,
    borderCurve: "continuous",
    padding: SPACE.sm + 2,
    gap: 2,
  },
  footer: { paddingHorizontal: SPACE.lg },
  rowText: { gap: SPACE.xs },
});
