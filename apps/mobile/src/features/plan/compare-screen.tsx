/**
 * Compare cards for my spending (POST /recommendations/fit, the web's Compare tab). Pick
 * cards (the plan's suggestions, or `?card=` slugs); they're ranked by net yearly value and
 * one at a time gets the full report: the verdict, where it earns more than your cards (by
 * name), reward and spending overlap, rates by category and gains by category.
 *
 * `?card=a&vs=b` opens two cards head to head instead (TwoCardScreen).
 */
import type { CatalogCard, components } from "@rp/api-client";
import { feeText } from "@rp/shared/card-format";
import type { FitResult } from "@rp/shared/compare";
import { formatDate, formatUsd } from "@rp/shared/format";
import { signedUsd } from "@rp/shared/recommendations";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { CardArt } from "@/components/card-art";
import { CardSearch, CardThumb } from "@/features/plan/card-search";
import { parseSlugs, verdictFor } from "@/features/plan/compare-logic";
import {
  BasisNote,
  GainsChart,
  OverlapMeters,
  RatesSection,
  toneColor,
} from "@/features/plan/compare-parts";
import { Chip, ChipGroup, Reasons } from "@/features/plan/controls";
import { planHref, useCatalogCards, useFit, usePlan, useWalletCards } from "@/features/plan/data";
import { DEFAULT_SPENDING, rankFits, type SpendingState } from "@/features/plan/logic";
import { SpendingControls } from "@/features/plan/spending-controls";
import { TwoCardScreen } from "@/features/plan/two-card-screen";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";
import { LastVerified } from "@/ui/disclaimer";
import { Row, Section } from "@/ui/list";
import { Screen } from "@/ui/screen";
import { Segmented } from "@/ui/segmented";
import { EmptyState, ErrorState, Loading } from "@/ui/states";
import { Stat, StatRow } from "@/ui/stat";
import { Txt } from "@/ui/text";
import { SPACE } from "@/ui/theme";

type FitResponse = components["schemas"]["FitResponse"];

const MAX_CARDS = 10;
const SUGGESTED = 5;

const RANK = [
  { value: "yearly", label: "Every year" },
  { value: "first", label: "First year" },
] as const;

function one(value: string | string[] | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

/** The card art, name and LastVerified, then the numbers: net a year and first year first. */
export function CardHero({
  result,
  catalog,
}: {
  result: FitResult;
  catalog: CatalogCard | undefined;
}) {
  return (
    <View style={styles.hero}>
      <View
        style={styles.art}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
      >
        <CardArt
          name={result.card.name}
          issuer={result.card.issuer}
          network={result.card.network}
          color={result.card.color}
          annualFeeCents={catalog?.annual_fee_cents ?? result.annual_fee_cents}
        />
      </View>
      <View style={styles.heading}>
        <Txt variant="title2" accessibilityRole="header">
          {result.card.name}
        </Txt>
        <Txt variant="subheadline" color="secondaryLabel">
          {result.card.issuer} · {result.card.program.name}
        </Txt>
        <LastVerified date={result.card.last_verified_on} />
      </View>
      <StatRow>
        <Stat
          label="Net a year"
          value={signedUsd(result.steady_state_net_cents)}
          note="after the fee, over your cards"
          color={toneColor(result.steady_state_net_cents)}
        />
        <Stat
          label="First year"
          value={signedUsd(result.first_year_net_cents)}
          note="with the bonus and credits"
          color={toneColor(result.first_year_net_cents)}
        />
      </StatRow>
      <StatRow>
        <Stat
          label="Annual fee"
          value={feeText(result.annual_fee_cents)}
          note={
            result.first_year_fee_cents !== result.annual_fee_cents
              ? `${feeText(result.first_year_fee_cents)} the first year`
              : undefined
          }
        />
        <Stat
          label="Sign-up bonus"
          value={
            result.signup_bonus_reachable === null ? "None" : formatUsd(result.signup_bonus_cents)
          }
          note={
            result.signup_bonus_reachable === false
              ? "more than you usually spend in time"
              : undefined
          }
        />
      </StatRow>
    </View>
  );
}

/** Bonus, credits, pooling and new programs: the first-year extras and what else changes. */
export function ExtrasSection({ result }: { result: FitResult }) {
  return (
    <Section title="Bonus, credits and programs">
      <Row
        title="Sign-up bonus"
        subtitle={
          result.signup_bonus_reachable === false
            ? "More than you usually spend in the time allowed"
            : undefined
        }
        detail={
          result.signup_bonus_reachable === null
            ? "None listed"
            : formatUsd(result.signup_bonus_cents)
        }
      />
      <Row
        title="Credits and awards"
        subtitle="A year, at the share you'd use"
        detail={formatUsd(result.benefits_cents)}
      />
      <Row
        title="Rewards it adds"
        subtitle="A year, over your cards"
        detail={signedUsd(result.marginal_rewards_cents)}
      />
      <Row title="First-year fee" detail={feeText(result.first_year_fee_cents)} />
      {result.new_programs.length > 0 ? (
        <Row title="New program" subtitle={result.new_programs.map((p) => p.name).join(", ")} />
      ) : null}
      {result.pooling_unlocks.map((p) => (
        <Row
          key={p.user_card_id}
          title={`Pools with your ${p.card_name}`}
          subtitle={`It would earn ${p.to_program.name} instead of ${p.from_program.name}`}
          detail={signedUsd(p.extra_cents)}
        />
      ))}
    </Section>
  );
}

/** The full report for one card against yours. */
function CardReport({
  result,
  data,
  catalog,
  cards,
  held,
  logged,
  onLoggedChange,
  usesBudget,
}: {
  result: FitResult;
  data: FitResponse;
  catalog: CatalogCard | undefined;
  cards: readonly CatalogCard[];
  held: readonly string[];
  logged: boolean;
  onLoggedChange: (logged: boolean) => void;
  usesBudget: boolean;
}) {
  const router = useRouter();
  const [picking, setPicking] = useState(false);
  const verdict = verdictFor(result);
  const slug = result.card.slug;
  return (
    <View style={styles.report}>
      <CardHero result={result} catalog={catalog} />

      <Section kind="content" title="Verdict">
        <Badge label={verdict.badge} tone={verdict.tone} />
        <Txt variant="subheadline">{verdict.text}</Txt>
      </Section>

      <Section
        title="Where it earns more"
        kind="content"
        footer="Against your best open card in each category, by name."
      >
        {result.highlights.length > 0 ? (
          <Reasons lines={result.highlights} />
        ) : (
          <Txt variant="subheadline" color="secondaryLabel">
            Your cards already match or beat it in every category.
          </Txt>
        )}
      </Section>

      <BasisNote
        basis={data.spending_basis}
        logged={logged}
        onLoggedChange={onLoggedChange}
        usesBudget={usesBudget}
      />

      <OverlapMeters result={result} basis={data.spending_basis} />
      <RatesSection result={result} />
      <GainsChart result={result} />

      {result.reasons.length > 0 ? (
        <Section title="Why" kind="content">
          <Reasons lines={result.reasons} />
        </Section>
      ) : null}

      <ExtrasSection result={result} />

      <Section>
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
            cards={cards}
            exclude={[slug, ...held]}
            label={`Compare ${result.card.name} with`}
            placeholder="Search for the other card"
            onPick={(other) => {
              setPicking(false);
              router.push(planHref.twoCards(slug, other.slug));
            }}
          />
        ) : null}
        <Row
          icon={{ ios: "creditcard", android: "credit_card" }}
          title="Card details"
          accessory="chevron"
          onPress={() => {
            router.push(planHref.card(slug));
          }}
        />
        <Row
          icon={{ ios: "wand.and.stars", android: "auto_fix_high" }}
          title="Try it in What if"
          accessory="chevron"
          onPress={() => {
            router.push(planHref.whatIf(slug));
          }}
        />
      </Section>
    </View>
  );
}

function MultiCompare({ initial }: { initial: string[] }) {
  const router = useRouter();
  // null: not chosen yet, so use the plan's suggestions.
  const [chosen, setChosen] = useState<string[] | null>(initial.length > 0 ? initial : null);
  const [spending, setSpending] = useState<SpendingState>(DEFAULT_SPENDING);
  const [rankBy, setRankBy] = useState<"yearly" | "first">("yearly");
  const [focus, setFocus] = useState<string | null>(initial[0] ?? null);

  const catalog = useCatalogCards();
  const wallet = useWalletCards();
  const plan = usePlan(spending.memberId ?? "", 12);
  const cards = catalog.data?.cards ?? [];
  const bySlug = new Map(cards.map((c) => [c.slug, c]));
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

  const { query: fit, body } = useFit(slugs, spending);
  const ranked = fit.data ? rankFits(fit.data.results, rankBy) : [];
  const focused = ranked.find((r) => r.card.slug === focus) ?? ranked[0];
  const [first, second] = ranked;
  const openTwo =
    first && second
      ? () => {
          router.push(planHref.twoCards(first.card.slug, second.card.slug));
        }
      : null;

  return (
    <>
      <Stack.Screen options={{ title: "Compare cards" }} />
      {openTwo ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            icon="rectangle.split.2x1"
            accessibilityLabel="Compare the top two head to head"
            onPress={openTwo}
          />
        </Stack.Toolbar>
      ) : null}
      <Screen disclaimer="issuer" onRefresh={() => fit.refetch()}>
        <Txt variant="subheadline" color="secondaryLabel" style={styles.intro}>
          What each card would add to the cards you already have: its rates against yours, and what
          that means on your spending.
        </Txt>
        <Section
          title="Cards to compare"
          kind="content"
          footer={
            chosen === null && suggested.length > 0
              ? `Suggested from your plan. Tap a card to take it out, or add others (up to ${String(MAX_CARDS)}).`
              : `Tap a card to take it out. Up to ${String(MAX_CARDS)}.`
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
              cards={cards}
              exclude={[...slugs, ...held]}
              label="Add a card to compare"
              placeholder="Add a card"
              onPick={(card) => {
                edit([...slugs, card.slug]);
                setFocus(card.slug);
              }}
            />
          </Section>
        ) : null}

        {body === null ? null : fit.isPending ? (
          <Loading label="Comparing" />
        ) : fit.isError ? (
          <ErrorState error={fit.error} onRetry={() => void fit.refetch()} />
        ) : (
          <View style={styles.results} accessibilityLiveRegion="polite">
            <Txt variant="footnote" color="secondaryLabel" style={styles.intro}>
              For {fit.data.member.name}, on {formatUsd(fit.data.spend_cents)} of spending from{" "}
              {formatDate(fit.data.period_start)} to {formatDate(fit.data.period_end)}.
            </Txt>
            {fit.data.spend_cents === 0 ? (
              <Section kind="content">
                <Txt variant="headline">No spending to compare yet</Txt>
                <Txt variant="subheadline" color="secondaryLabel">
                  The rates below still compare. Log spending, or enter a yearly budget under
                  Spending to use, to see what they&apos;re worth to you.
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
              <View style={styles.block}>
                <Segmented label="Rank by" options={RANK} value={rankBy} onChange={setRankBy} />
                <Section title="Ranking" footer="Tap a card to see its full comparison below.">
                  {ranked.map((r, i) => {
                    const v = verdictFor(r);
                    const net =
                      rankBy === "yearly" ? r.steady_state_net_cents : r.first_year_net_cents;
                    const selected = r.card.slug === focused?.card.slug;
                    return (
                      <Row
                        key={r.card.slug}
                        leading={
                          <View style={styles.rankLead}>
                            <Txt
                              variant="headline"
                              color="secondaryLabel"
                              numeric
                              style={styles.rank}
                            >
                              {i + 1}
                            </Txt>
                            <CardThumb
                              card={{
                                name: r.card.name,
                                issuer: r.card.issuer,
                                network: r.card.network,
                                color: r.card.color,
                                annual_fee_cents: r.annual_fee_cents,
                              }}
                            />
                          </View>
                        }
                        title={<Txt weight={selected ? "600" : "400"}>{r.card.name}</Txt>}
                        subtitle={
                          <View style={styles.rankSub}>
                            <Txt variant="subheadline" numeric color={toneColor(net)}>
                              {signedUsd(net)} {rankBy === "yearly" ? "a year" : "first year"}
                            </Txt>
                            <Badge label={v.badge} tone={v.tone} />
                          </View>
                        }
                        accessory={selected ? "check" : <View style={styles.check} />}
                        accessibilityLabel={`Number ${String(i + 1)}: ${r.card.name}, ${signedUsd(r.steady_state_net_cents)} a year after the fee, ${v.badge}${selected ? ", shown below" : ""}`}
                        accessibilityHint="Shows this card's comparison below"
                        onPress={() => {
                          setFocus(r.card.slug);
                        }}
                      />
                    );
                  })}
                  {openTwo && first && second ? (
                    <Row
                      icon={{ ios: "rectangle.split.2x1", android: "compare" }}
                      title="Compare the top two head to head"
                      subtitle={`${first.card.name} vs ${second.card.name}`}
                      accessory="chevron"
                      onPress={openTwo}
                    />
                  ) : null}
                </Section>
              </View>
            ) : null}
            {focused ? (
              <CardReport
                key={focused.card.slug}
                result={focused}
                data={fit.data}
                catalog={bySlug.get(focused.card.slug)}
                cards={cards}
                held={held}
                logged={spending.logged}
                onLoggedChange={(logged) => {
                  setSpending({ ...spending, logged });
                }}
                usesBudget={spending.source === "profile"}
              />
            ) : null}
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

        <View style={styles.block}>
          <Txt variant="title3" weight="700" accessibilityRole="header" style={styles.intro}>
            Spending to use
          </Txt>
          <SpendingControls value={spending} onChange={setSpending} />
        </View>
      </Screen>
    </>
  );
}

export function CompareScreen() {
  const params = useLocalSearchParams<{ card?: string; vs?: string; mode?: string }>();
  const cards = parseSlugs(params.card, MAX_CARDS);
  const vs = one(params.vs);
  if (vs || one(params.mode) === "two") return <TwoCardScreen a={cards[0] ?? ""} b={vs} />;
  return <MultiCompare initial={cards} />;
}

const styles = StyleSheet.create({
  intro: { paddingHorizontal: SPACE.xs },
  hero: { gap: SPACE.lg },
  art: { paddingHorizontal: SPACE.xxl },
  heading: { gap: SPACE.xs, paddingHorizontal: SPACE.xs },
  report: { gap: SPACE.xxl },
  block: { gap: SPACE.md },
  rankLead: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  check: { width: 16 },
  rank: { width: 20, textAlign: "center" },
  rankSub: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.sm },
  results: { gap: SPACE.xxl },
});
