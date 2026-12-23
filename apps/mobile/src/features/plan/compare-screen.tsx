/**
 * Compare cards for my spending (POST /recommendations/fit, the web's Compare tab): what
 * each card would add to the cards you hold, ranked by net yearly value, with the overlap
 * split and the reasons. Starts with the plan's suggestions (or `?card=` slugs).
 */
import { unwrap, type CatalogCard } from "@rp/api-client";
import { feeText } from "@rp/shared/card-format";
import { formatDate, formatUsd } from "@rp/shared/format";
import {
  centsPerDollar,
  overlapSplit,
  sharePct,
  signedUsd,
  type FitResult,
} from "@rp/shared/recommendations";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { CardArt } from "@/components/card-art";
import { CardSearch } from "@/features/plan/card-search";
import { Chip, ChipGroup, Disclosure, Figures, Reasons } from "@/features/plan/controls";
import { planHref, useCatalogCards, usePlan, useWalletCards } from "@/features/plan/data";
import {
  DEFAULT_SPENDING,
  gainRows,
  rankFits,
  spendingInput,
  type SpendingState,
} from "@/features/plan/logic";
import { SpendingControls } from "@/features/plan/spending-controls";
import { useDebouncedValue } from "@/features/plan/use-debounced-value";
import { api } from "@/lib/api";
import { Button } from "@/ui/button";
import { LastVerified } from "@/ui/disclaimer";
import { Icon } from "@/ui/icon";
import { Section } from "@/ui/list";
import { Screen } from "@/ui/screen";
import { Segmented } from "@/ui/segmented";
import { EmptyState, ErrorState, Loading } from "@/ui/states";
import { Txt, type TextColor } from "@/ui/text";
import { SPACE, useTheme } from "@/ui/theme";

const MAX_CARDS = 10;
const SUGGESTED = 5;

const RANK = [
  { value: "yearly", label: "Every year" },
  { value: "first", label: "First year" },
] as const;

function toneColor(cents: number): TextColor {
  return cents > 0 ? "success" : cents < 0 ? "warning" : "label";
}

function FitCard({
  result,
  rank,
  catalog,
}: {
  result: FitResult;
  rank: number;
  catalog: CatalogCard | undefined;
}) {
  const router = useRouter();
  const { colors } = useTheme();
  const split = overlapSplit(result.categories);
  const gains = gainRows(result.categories);
  const name = result.card.name;
  return (
    <Section kind="content">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Number ${rank}: ${name}, ${signedUsd(result.steady_state_net_cents)} a year after the fee`}
        accessibilityHint="Opens the card's details"
        onPress={() => {
          router.push(planHref.card(result.card.slug));
        }}
        style={({ pressed }) => [styles.head, pressed ? styles.pressed : null]}
      >
        <Txt variant="headline" color="secondaryLabel" numeric style={styles.rank}>
          {rank}
        </Txt>
        <View style={styles.thumb}>
          <CardArt
            size="sm"
            name={name}
            issuer={result.card.issuer}
            network={result.card.network}
            color={result.card.color}
            annualFeeCents={catalog?.annual_fee_cents ?? result.annual_fee_cents}
          />
        </View>
        <View style={styles.flex}>
          <Txt variant="headline">{name}</Txt>
          <Txt variant="footnote" color="secondaryLabel">
            {result.card.issuer} · {feeText(result.annual_fee_cents)} a year
          </Txt>
        </View>
        <Icon
          name={{ ios: "chevron.right", android: "chevron_right" }}
          size={13}
          color={colors.tertiaryLabel}
          weight="bold"
        />
      </Pressable>
      <LastVerified date={result.card.last_verified_on} />

      <Figures
        items={[
          {
            label: "Every year",
            value: signedUsd(result.steady_state_net_cents),
            note: `after the ${feeText(result.annual_fee_cents)} fee`,
            color: toneColor(result.steady_state_net_cents),
          },
          {
            label: "Rewards it adds",
            value: signedUsd(result.marginal_rewards_cents),
            note: "a year over your cards",
            color: toneColor(result.marginal_rewards_cents),
          },
          {
            label: "First year",
            value: signedUsd(result.first_year_net_cents),
            note: `with ${formatUsd(result.first_year_extras_cents)} in extras`,
            color: toneColor(result.first_year_net_cents),
          },
          {
            label: "Overlap",
            value: `${result.overlap_pct}%`,
            note: "of your spending it doesn't improve",
          },
        ]}
      />

      {split.totalCents > 0 ? (
        <View style={styles.split}>
          <Txt variant="subheadline">
            <Txt variant="subheadline" weight="700">
              {result.overlap_pct}% overlap
            </Txt>
            : {name} beats your current best card on {formatUsd(split.wonCents)} of{" "}
            {formatUsd(split.totalCents)} in spending.
          </Txt>
          <Txt variant="footnote" color="secondaryLabel">
            <Txt variant="footnote" weight="600" color="label">
              Adds value on:{" "}
            </Txt>
            {split.newCategories.length
              ? split.newCategories
                  .map(
                    (c) =>
                      `${c.category.name} (+${formatUsd(c.gain_cents)}, wins ${sharePct(c.won_cents, c.spend_cents)}% of it)`,
                  )
                  .join("; ")
              : "Nothing: your cards already do as well everywhere."}
          </Txt>
          <Txt variant="footnote" color="secondaryLabel">
            <Txt variant="footnote" weight="600" color="label">
              Already covered:{" "}
            </Txt>
            {split.coveredCategories.length
              ? split.coveredCategories
                  .map((c) =>
                    c.best_before
                      ? `${c.category.name} (${c.best_before} is as good or better)`
                      : c.category.name,
                  )
                  .join("; ")
              : "Nothing"}
          </Txt>
        </View>
      ) : null}

      <Reasons title="Why" lines={result.reasons} />

      <Disclosure title="Gains by category and first-year extras">
        {gains.length === 0 ? (
          <Txt variant="footnote" color="secondaryLabel">
            It doesn&apos;t earn more than your current cards in any category.
          </Txt>
        ) : (
          gains.map((c) => {
            const before = centsPerDollar(c.before_cents, c.spend_cents);
            const after = centsPerDollar(c.after_cents, c.spend_cents);
            return (
              <View
                key={c.category.slug}
                style={styles.gain}
                accessible
                accessibilityLabel={`${c.category.name}: now ${formatUsd(c.before_cents)}, with it ${formatUsd(c.after_cents)}, change ${signedUsd(c.gain_cents)} a year`}
              >
                <View style={styles.flex}>
                  <Txt variant="subheadline">{c.category.name}</Txt>
                  <Txt variant="caption1" color="secondaryLabel">
                    {formatUsd(c.spend_cents)} spent
                    {c.best_before ? ` · now on ${c.best_before}` : ""}
                  </Txt>
                  <Txt variant="caption1" color="secondaryLabel" numeric>
                    {formatUsd(c.before_cents)}
                    {before ? ` (${before})` : ""} → {formatUsd(c.after_cents)}
                    {after ? ` (${after})` : ""}
                  </Txt>
                </View>
                <Txt variant="subheadline" weight="600" numeric color={toneColor(c.gain_cents)}>
                  {signedUsd(c.gain_cents)}
                </Txt>
              </View>
            );
          })
        )}
        <View style={styles.extras}>
          <Txt variant="footnote" color="secondaryLabel">
            Sign-up bonus:{" "}
            {result.signup_bonus_reachable === null
              ? "None listed"
              : `${formatUsd(result.signup_bonus_cents)}${
                  result.signup_bonus_reachable
                    ? ""
                    : " (more than you usually spend in the time allowed)"
                }`}
          </Txt>
          <Txt variant="footnote" color="secondaryLabel">
            Credits and awards: {formatUsd(result.benefits_cents)} a year at your usage
          </Txt>
          <Txt variant="footnote" color="secondaryLabel">
            First-year fee: {formatUsd(result.first_year_fee_cents)}
          </Txt>
          {result.new_programs.length > 0 ? (
            <Txt variant="footnote" color="secondaryLabel">
              New program: {result.new_programs.map((p) => p.name).join(", ")}
            </Txt>
          ) : null}
          {result.pooling_unlocks.map((p) => (
            <Txt key={p.user_card_id} variant="footnote" color="secondaryLabel">
              Your {p.card_name} would earn {p.to_program.name} instead of {p.from_program.name} (
              {signedUsd(p.extra_cents)} a year).
            </Txt>
          ))}
        </View>
      </Disclosure>

      <View style={styles.actions}>
        <Button
          title="Card details"
          variant="tinted"
          size="small"
          onPress={() => {
            router.push(planHref.card(result.card.slug));
          }}
        />
        <Button
          title="Try it in What if"
          variant="plain"
          size="small"
          onPress={() => {
            router.push(planHref.whatIf(result.card.slug));
          }}
        />
      </View>
    </Section>
  );
}

export function CompareScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ card?: string }>();
  const fromLink = (typeof params.card === "string" ? params.card : "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, MAX_CARDS);
  // null: not chosen yet, so use the plan's suggestions.
  const [chosen, setChosen] = useState<string[] | null>(fromLink.length > 0 ? fromLink : null);
  const [spending, setSpending] = useState<SpendingState>(DEFAULT_SPENDING);
  const [rankBy, setRankBy] = useState<"yearly" | "first">("yearly");

  const catalog = useCatalogCards();
  const wallet = useWalletCards();
  const plan = usePlan(spending.memberId ?? "", 12);
  const bySlug = new Map((catalog.data?.cards ?? []).map((c) => [c.slug, c]));
  const held = (wallet.data?.cards ?? [])
    .filter((c) => c.status === "open")
    .map((c) => c.card.slug);
  const suggested = plan.data
    ? [
        ...new Set([
          ...plan.data.months.flatMap((m) => (m.pick ? [m.pick.card.slug] : [])),
          ...plan.data.candidates.map((c) => c.card.slug),
        ]),
      ]
        .filter((s) => !held.includes(s))
        .slice(0, SUGGESTED)
    : [];
  const slugs = chosen ?? suggested;
  const edit = (next: string[]) => {
    setChosen(next.slice(0, MAX_CARDS));
  };

  // Debounce a string so the settled value only changes when the request does.
  const settled = JSON.parse(useDebouncedValue(JSON.stringify({ slugs, spending }), 400)) as {
    slugs: string[];
    spending: SpendingState;
  };
  const input = spendingInput(settled.spending);
  const body =
    "error" in input || settled.slugs.length === 0 ? null : { ...input, card_slugs: settled.slugs };
  const fit = useQuery({
    queryKey: ["recommendations", "fit", body],
    queryFn: () =>
      body
        ? unwrap(api.POST("/api/v1/recommendations/fit", { body }))
        : Promise.reject(new Error("Nothing to compare yet.")),
    enabled: body !== null,
    placeholderData: keepPreviousData,
  });
  const ranked = fit.data ? rankFits(fit.data.results, rankBy) : [];

  return (
    <>
      <Stack.Screen options={{ title: "Compare cards" }} />
      <Screen disclaimer="issuer" onRefresh={() => fit.refetch()}>
        <Txt variant="subheadline" color="secondaryLabel" style={styles.intro}>
          What each card would add to the cards you already have, on your own spending.
        </Txt>
        <Section
          title="Cards to compare"
          kind="content"
          footer={
            chosen === null && suggested.length > 0
              ? "Suggested from your plan. Tap a card to take it out, or add others (up to 10)."
              : `Tap a card to take it out. Up to ${MAX_CARDS}.`
          }
        >
          {slugs.length > 0 ? (
            <ChipGroup>
              {slugs.map((slug) => {
                const name = bySlug.get(slug)?.name ?? slug;
                return (
                  <Chip
                    key={slug}
                    role="button"
                    label={name}
                    selected
                    icon={{ ios: "xmark", android: "close" }}
                    accessibilityLabel={`Take ${name} out`}
                    onPress={() => {
                      edit(slugs.filter((s) => s !== slug));
                    }}
                  />
                );
              })}
            </ChipGroup>
          ) : (
            <Txt variant="subheadline" color="secondaryLabel">
              {plan.isPending && chosen === null
                ? "Finding cards from your plan…"
                : "No cards yet. Search for one below."}
            </Txt>
          )}
        </Section>
        {slugs.length < MAX_CARDS ? (
          <Section>
            <CardSearch
              cards={catalog.data?.cards ?? []}
              exclude={[...slugs, ...held]}
              label="Add a card to compare"
              placeholder="Add a card"
              onPick={(card) => {
                edit([...slugs, card.slug]);
              }}
            />
          </Section>
        ) : null}

        <SpendingControls value={spending} onChange={setSpending} />

        {body === null ? null : fit.isPending ? (
          <Loading label="Comparing" />
        ) : fit.isError ? (
          <ErrorState error={fit.error} onRetry={() => void fit.refetch()} />
        ) : (
          <View style={styles.results} accessibilityLiveRegion="polite">
            <Txt variant="footnote" color="secondaryLabel" style={styles.intro}>
              For {fit.data.member.name}, on {formatUsd(fit.data.spend_cents)} of{" "}
              {fit.data.spending_source === "profile" ? "yearly budget" : "spending"} from{" "}
              {formatDate(fit.data.period_start)} to {formatDate(fit.data.period_end)}.
            </Txt>
            {fit.data.spend_cents === 0 ? (
              <Section kind="content">
                <Txt variant="headline">No spending to compare yet</Txt>
                <Txt variant="subheadline" color="secondaryLabel">
                  Log your spending, or switch to a yearly budget above.
                </Txt>
                <Button
                  title="Log spending"
                  variant="tinted"
                  size="small"
                  icon={{ ios: "plus", android: "add" }}
                  onPress={() => {
                    router.push("/add-spending");
                  }}
                />
              </Section>
            ) : null}
            {ranked.length > 1 ? (
              <Segmented label="Rank by" options={RANK} value={rankBy} onChange={setRankBy} />
            ) : null}
            {ranked.map((r, i) => (
              <FitCard
                key={r.card.slug}
                result={r}
                rank={i + 1}
                catalog={bySlug.get(r.card.slug)}
              />
            ))}
            {fit.data.disclaimers.length > 0 ? (
              <Txt variant="caption1" color="secondaryLabel">
                {fit.data.disclaimers.join(" ")}
              </Txt>
            ) : null}
          </View>
        )}
        {slugs.length === 0 && !plan.isPending ? (
          <EmptyState
            icon={{ ios: "rectangle.stack.badge.plus", android: "library_add" }}
            title="Pick cards to compare"
            message="Search above for any card to see what it would add to yours."
          />
        ) : null}
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  intro: { paddingHorizontal: SPACE.xs },
  head: { flexDirection: "row", alignItems: "center", gap: SPACE.md, minHeight: 44 },
  pressed: { opacity: 0.6 },
  rank: { width: 20, textAlign: "center" },
  thumb: { width: 56 },
  split: { gap: SPACE.xs },
  gain: { flexDirection: "row", alignItems: "center", gap: SPACE.md, paddingVertical: 4 },
  extras: { gap: 2, paddingTop: SPACE.sm },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm },
  results: { gap: SPACE.xxl },
});
