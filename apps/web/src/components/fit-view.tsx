"use client";

import { unwrap } from "@rp/api-client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

import {
  BasisNote,
  CompareHeader,
  FitExtras,
  FitVerdictBanner,
  GainsChart,
  OverlapMeasures,
  CompareSpending,
  RateComparison,
  Segmented,
  useCompareQuery,
  useCompareSpending,
} from "@/components/compare-parts";
import { CardPicker } from "@/components/card-picker";
import { HeadToHeadView } from "@/components/head-to-head-view";
import { useWalletCards } from "@/components/spending-controls";
import { Button } from "@/components/ui/button";
import { InlineNotice } from "@/components/ui/inline-notice";
import { Section, SectionStack } from "@/components/ui/section";
import { ErrorBlock, LoadingBlock } from "@/components/ui/status-blocks";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/auth";
import type { FitResult, SpendingBasis } from "@rp/shared/compare";
import { compareTwoHref, parseVs } from "@rp/shared/compare-view";
import { formatDate, formatUsd } from "@rp/shared/format";
import { nextHref } from "@rp/shared/next-card";

/**
 * Everything about one candidate against your cards, in reading order: the verdict and
 * where it earns more, both overlap measures, the rate table, gains by category, the
 * reasons and the first-year extras.
 */
export function FitResultView({
  result,
  source,
}: {
  result: FitResult;
  source: SpendingBasis["source"];
}) {
  return (
    <SectionStack>
      <FitVerdictBanner result={result} />
      <Section
        title="How much it overlaps your cards"
        description="Two ways to look at it: by earn rate, and by where your money goes."
      >
        <OverlapMeasures result={result} source={source} />
      </Section>
      <Section
        title="Rates by category"
        description="This card's value per $1 against your best card in each category."
      >
        <RateComparison result={result} source={source} />
      </Section>
      <Section title="Gains by category" card>
        <GainsChart result={result} />
      </Section>
      <Section title="Why" card>
        <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm">
          {result.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </Section>
      <Section title="First-year extras and more" card>
        <FitExtras result={result} />
      </Section>
    </SectionStack>
  );
}

function ModeSwitch({ two }: { two: boolean }) {
  const setQuery = useCompareQuery();
  return (
    <Segmented
      label="Compare"
      value={two ? "two" : "one"}
      onChange={(mode) => {
        setQuery({ vs: mode === "two" ? "" : null });
      }}
      options={[
        { value: "one", label: "One card with mine" },
        { value: "two", label: "Two cards head to head" },
      ]}
    />
  );
}

/**
 * Compare a card: what one catalog card adds to the cards you hold (`?card=<slug>`;
 * `?category=<slug>` suggests cards strong there). With `?vs=` it compares two catalog
 * cards with each other and with yours.
 */
export function FitView() {
  const params = useSearchParams();
  const slug = params.get("card") ?? "";
  const vs = parseVs(params);
  return (
    <SectionStack>
      <ModeSwitch two={vs !== null} />
      {vs !== null ? <HeadToHeadView a={slug} b={vs} /> : <OneCard slug={slug} />}
    </SectionStack>
  );
}

function OneCard({ slug }: { slug: string }) {
  const params = useSearchParams();
  const category = params.get("category") ?? "";
  const setQuery = useCompareQuery();
  const { spending, setSpending, input, basis, setBasis } = useCompareSpending();
  const wallet = useWalletCards();
  const held = (wallet.data?.cards ?? [])
    .filter((c) => c.status === "open")
    .map((c) => c.card.slug);

  const body = "error" in input || !slug ? null : { ...input, card_slugs: [slug] };
  const fit = useQuery({
    queryKey: ["recommendations", "fit", body],
    queryFn: () =>
      body
        ? unwrap(api.POST("/api/v1/recommendations/fit", { body }))
        : Promise.reject(new Error("Nothing to analyze yet.")),
    enabled: body !== null,
    placeholderData: keepPreviousData,
  });
  const result = fit.data?.results.find((r) => r.card.slug === slug);

  if (!slug) {
    return (
      <Section
        title="Compare a card with yours"
        description="Pick any card to see how its rewards line up with the cards you already have, and what it would add on your spending."
        card
      >
        <CardPicker
          onPick={(next) => {
            setQuery({ card: next });
          }}
          category={category}
          exclude={held}
        />
      </Section>
    );
  }

  return (
    <SectionStack>
      {fit.isPending && body !== null ? (
        <LoadingBlock variant="tiles" rows={4} label="Comparing" />
      ) : fit.isError ? (
        <ErrorBlock onRetry={() => void fit.refetch()} retrying={fit.isFetching}>
          {errorMessage(fit.error)}
        </ErrorBlock>
      ) : result && fit.data ? (
        <div className="flex flex-col gap-8" aria-busy={fit.isFetching}>
          <CompareHeader
            result={result}
            actions={
              <>
                <Button
                  variant="outline"
                  className="pointer-coarse:h-11"
                  onClick={() => {
                    setQuery({ card: null });
                  }}
                >
                  Choose another card
                </Button>
                <Button asChild variant="outline" className="pointer-coarse:h-11">
                  <Link href={compareTwoHref(slug)}>Compare with another card</Link>
                </Button>
                <Button asChild variant="ghost" className="pointer-coarse:h-11">
                  <Link href={`/cards/${slug}`}>Card details</Link>
                </Button>
                <Button asChild variant="ghost" className="pointer-coarse:h-11">
                  <Link href={nextHref({ tab: "what-if", add: slug })}>Try it in What if</Link>
                </Button>
              </>
            }
          />
          <div className="flex flex-col gap-2">
            <BasisNote basis={fit.data.spending_basis} chosen={basis} onChoose={setBasis} />
            <p className="text-xs text-muted-foreground">
              For {fit.data.member.name}, on {formatUsd(fit.data.spend_cents)} of{" "}
              {fit.data.spending_source === "profile" ? "yearly budget" : "spending"} from{" "}
              {formatDate(fit.data.period_start)} to {formatDate(fit.data.period_end)}.
            </p>
          </div>
          {fit.data.spend_cents === 0 ? (
            <InlineNotice
              title="No spending to compare yet"
              action={
                <Button asChild size="sm" variant="outline">
                  <Link href="/spending">Add spending</Link>
                </Button>
              }
            >
              The rates below still compare. Add your spending, or switch to a yearly budget, to see
              what they&apos;re worth a year.
            </InlineNotice>
          ) : null}
          <FitResultView result={result} source={fit.data.spending_source} />
          <p className="text-xs text-muted-foreground">{fit.data.disclaimers.join(" ")}</p>
        </div>
      ) : null}

      <CompareSpending spending={spending} setSpending={setSpending} input={input} />
    </SectionStack>
  );
}
