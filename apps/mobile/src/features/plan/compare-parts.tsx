/**
 * Pieces Compare, two-card compare, What if and the card detail share: the spending basis
 * note with its "Use only my spending" switch, the two overlap meters, the rate rows with
 * their filter, and the "Gains by category" diverging bars.
 */
import {
  basisText,
  cpd,
  gainBars,
  hasSpendingGains,
  signedCpd,
  VERDICT_LABEL,
  type CategoryRate,
  type FitResult,
  type GainMode,
  type SpendingBasis,
} from "@rp/shared/compare";
import { formatUsd } from "@rp/shared/format";
import { signedUsd } from "@rp/shared/recommendations";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import {
  earnText,
  filteredRates,
  RATE_FILTERS,
  rateA11y,
  rateNotes,
  rewardOverlap,
  spendingOverlap,
  VERDICT_TONE,
  yourCardName,
  type RateFilter,
} from "@/features/plan/compare-logic";
import { SwitchRow } from "@/features/plan/controls";
import { Badge, Meter } from "@/ui/badge";
import { Button } from "@/ui/button";
import { Row, Section } from "@/ui/list";
import { Segmented } from "@/ui/segmented";
import { Txt, type TextColor } from "@/ui/text";
import { RADIUS, SPACE, useTheme } from "@/ui/theme";

export function toneColor(cents: number): TextColor {
  return cents > 0 ? "success" : cents < 0 ? "warning" : "label";
}

/**
 * Which spending the values use, in a sentence. While typical spending is blended in (or
 * you turned it off), a switch sends basis "logged": only the spending you've logged.
 * Entered budgets don't blend, so the switch is hidden for them.
 */
export function BasisNote({
  basis,
  logged,
  onLoggedChange,
  usesBudget,
}: {
  basis: SpendingBasis;
  logged: boolean;
  onLoggedChange: (logged: boolean) => void;
  usesBudget: boolean;
}) {
  const blendable = basis.source === "blended" || basis.source === "typical";
  const showSwitch = !usesBudget && (blendable || logged);
  return (
    <Section
      title="Spending used"
      footer={
        showSwitch
          ? logged
            ? "Values use only the spending you've logged, however little."
            : "Typical spending fills in until you've logged enough. Turn this on to see only your own."
          : undefined
      }
    >
      <Row
        icon={{ ios: "chart.pie.fill", android: "pie_chart" }}
        title={<Txt variant="subheadline">{basisText(basis)}</Txt>}
        accessibilityLabel={basisText(basis)}
      />
      {showSwitch ? (
        <SwitchRow label="Use only my spending" value={logged} onChange={onLoggedChange} />
      ) : null}
    </Section>
  );
}

/** Reward overlap (rates, no spending needed) and spending overlap, each with a sentence. */
export function OverlapMeters({ result, basis }: { result: FitResult; basis: SpendingBasis }) {
  const reward = rewardOverlap(result);
  const spending = spendingOverlap(result, basis);
  return (
    <Section
      title="Overlap with your cards"
      kind="content"
      footer="Overlap is how much a card repeats what your cards already earn. Lower means it adds more."
    >
      <View style={styles.meter}>
        <View style={styles.meterHead}>
          <Txt variant="subheadline" weight="600" style={styles.flex}>
            Reward overlap
          </Txt>
          <Txt variant="subheadline" numeric color="secondaryLabel">
            {reward.pct}%
          </Txt>
        </View>
        <Meter value={reward.pct} label={`Reward overlap: ${reward.text}`} />
        <Txt variant="footnote" color="secondaryLabel">
          {reward.text} By rates alone, whatever you spend.
        </Txt>
      </View>
      <View style={styles.meter}>
        <View style={styles.meterHead}>
          <Txt variant="subheadline" weight="600" style={styles.flex}>
            Spending overlap
          </Txt>
          <Txt variant="subheadline" numeric color="secondaryLabel">
            {spending.pct === null ? "No spending" : `${String(spending.pct)}%`}
          </Txt>
        </View>
        {spending.pct === null ? null : (
          <Meter value={spending.pct} label={`Spending overlap: ${spending.text}`} />
        )}
        <Txt variant="footnote" color="secondaryLabel">
          {spending.text}
        </Txt>
      </View>
    </Section>
  );
}

/** One category: this card vs your best card there (named), the difference and the gain. */
export function RateRow({ rate }: { rate: CategoryRate }) {
  const notes = rateNotes(rate);
  const edge = Number(rate.edge_cents_per_dollar);
  return (
    <View style={styles.rate} accessible accessibilityLabel={rateA11y(rate)}>
      <View style={styles.rateHead}>
        <Txt weight="600" style={styles.flex}>
          {rate.category.name}
        </Txt>
        <Badge label={VERDICT_LABEL[rate.verdict]} tone={VERDICT_TONE[rate.verdict]} />
      </View>
      <View style={styles.rateLine}>
        <Txt variant="subheadline" style={styles.flex}>
          This card
          <Txt variant="footnote" color="secondaryLabel">
            {` · ${earnText(rate.candidate)}`}
          </Txt>
        </Txt>
        <Txt variant="subheadline" weight="600" numeric>
          {cpd(rate.candidate.cents_per_dollar)}
        </Txt>
      </View>
      <View style={styles.rateLine}>
        <Txt variant="subheadline" style={styles.flex}>
          {yourCardName(rate)}
          {rate.your_best ? (
            <Txt variant="footnote" color="secondaryLabel">
              {` · ${earnText(rate.your_best)}`}
            </Txt>
          ) : null}
        </Txt>
        <Txt variant="subheadline" numeric color="secondaryLabel">
          {rate.your_best ? cpd(rate.your_best.cents_per_dollar) : "–"}
        </Txt>
      </View>
      <Txt variant="footnote" numeric color="secondaryLabel">
        <Txt
          variant="footnote"
          weight="600"
          numeric
          color={edge > 0 ? "success" : edge < 0 ? "warning" : "secondaryLabel"}
        >
          {signedCpd(rate.edge_cents_per_dollar)} per $1
        </Txt>
        {rate.spend_cents > 0
          ? ` · ${formatUsd(rate.spend_cents)} a year spent · ${signedUsd(rate.gain_cents)} a year`
          : " · no spending here yet"}
      </Txt>
      {notes.map((n) => (
        <Txt key={n} variant="caption1" color="secondaryLabel">
          {n}
        </Txt>
      ))}
    </View>
  );
}

/** Rates by category with a filter; "Earns more" also shows your top spending. */
export function RatesSection({ result }: { result: FitResult }) {
  const [filter, setFilter] = useState<RateFilter>("better");
  const { main, topSpending } = filteredRates(result.rates, filter);
  const label = RATE_FILTERS.find((f) => f.value === filter)?.label ?? "";
  const empty =
    filter === "better"
      ? "It doesn't earn more than your cards in any category."
      : filter === "same"
        ? "No category where it earns exactly what your cards do."
        : filter === "worse"
          ? "It earns at least as much as your cards everywhere."
          : "No categories to compare.";
  return (
    <View style={styles.block}>
      <Txt variant="title3" weight="700" accessibilityRole="header" style={styles.heading}>
        Rates by category
      </Txt>
      <Segmented
        label="Show categories"
        options={RATE_FILTERS}
        value={filter}
        onChange={setFilter}
      />
      <Section
        title={`${label} (${String(main.length)})`}
        footer="Cents per $1 at each program's point value. Your card is your best open card there."
      >
        {main.length > 0
          ? main.map((r) => <RateRow key={r.category.slug} rate={r} />)
          : [<Row key="none" title={<Txt variant="subheadline">{empty}</Txt>} />]}
      </Section>
      {topSpending.length > 0 ? (
        <Section title="Where you spend the most">
          {topSpending.map((r) => (
            <RateRow key={r.category.slug} rate={r} />
          ))}
        </Section>
      ) : null}
    </View>
  );
}

const MODES = [
  { value: "spending", label: "Your spending" },
  { value: "rate", label: "By rate" },
] as const;

const BAR_LIMIT = 8;

/**
 * Gains by category as horizontal diverging bars (gain to the right, loss to the left),
 * on your spending or by rate alone. Each bar is also a labelled element for VoiceOver.
 */
export function GainsChart({ result }: { result: FitResult }) {
  const { colors } = useTheme();
  const spending = hasSpendingGains(result);
  const [mode, setMode] = useState<GainMode>(spending ? "spending" : "rate");
  const [all, setAll] = useState(false);
  const bars = gainBars(result, mode);
  const shown = all ? bars : bars.slice(0, BAR_LIMIT);
  const max = Math.max(...bars.map((b) => Math.abs(b.value)), 0);
  const fallback = mode === "spending" && !spending;
  return (
    <View style={styles.block}>
      <Txt variant="title3" weight="700" accessibilityRole="header" style={styles.heading}>
        Gains by category
      </Txt>
      <Segmented label="Gains by" options={MODES} value={mode} onChange={setMode} />
      <Section
        kind="content"
        footer={
          fallback
            ? "No spending changes yet, so this shows the rate differences instead."
            : mode === "spending"
              ? "Yearly value it adds or loses on your spending, after caps."
              : "The rate difference per $1 against your best card, whatever you spend."
        }
      >
        {shown.length === 0 ? (
          <Txt variant="subheadline" color="secondaryLabel">
            It earns the same as your cards in every category.
          </Txt>
        ) : (
          shown.map((b) => {
            const width: `${number}%` = `${max > 0 ? (Math.abs(b.value) / max) * 100 : 0}%`;
            const up = b.value > 0;
            const fill = up ? colors.success : colors.warning;
            return (
              <View
                key={b.slug}
                style={styles.bar}
                accessible
                accessibilityLabel={`${b.category}: ${b.label}. ${b.detail}`}
              >
                <View style={styles.barHead}>
                  <Txt variant="subheadline" style={styles.flex}>
                    {b.category}
                  </Txt>
                  <Txt
                    variant="subheadline"
                    weight="600"
                    numeric
                    color={up ? "success" : "warning"}
                  >
                    {b.label}
                  </Txt>
                </View>
                <View style={styles.track}>
                  <View style={[styles.half, styles.left]}>
                    {up ? null : <View style={[styles.fill, { width, backgroundColor: fill }]} />}
                  </View>
                  <View style={[styles.axis, { backgroundColor: colors.separator }]} />
                  <View style={styles.half}>
                    {up ? <View style={[styles.fill, { width, backgroundColor: fill }]} /> : null}
                  </View>
                </View>
                <Txt variant="caption1" color="secondaryLabel">
                  {b.detail}
                </Txt>
              </View>
            );
          })
        )}
        {bars.length > BAR_LIMIT ? (
          <Button
            title={all ? "Show fewer" : `Show all ${String(bars.length)}`}
            variant="plain"
            size="small"
            onPress={() => {
              setAll(!all);
            }}
          />
        ) : null}
      </Section>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  block: { gap: SPACE.md },
  heading: { paddingHorizontal: SPACE.xs },
  meter: { gap: SPACE.xs },
  meterHead: { flexDirection: "row", alignItems: "baseline", gap: SPACE.sm },
  rate: { paddingHorizontal: SPACE.lg, paddingVertical: SPACE.md, gap: 3 },
  rateHead: { flexDirection: "row", alignItems: "center", gap: SPACE.sm, marginBottom: 2 },
  rateLine: { flexDirection: "row", alignItems: "baseline", gap: SPACE.sm },
  bar: { gap: 4 },
  barHead: { flexDirection: "row", alignItems: "baseline", gap: SPACE.sm },
  track: { flexDirection: "row", alignItems: "center", height: 12 },
  half: { flex: 1, height: 10, flexDirection: "row" },
  left: { justifyContent: "flex-end" },
  axis: { width: 1, height: 12 },
  fill: { height: "100%", borderRadius: RADIUS.capsule },
});
