"use client";

import { unwrap } from "@rp/api-client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

import { CardPicker, useCatalogCards } from "@/components/card-picker";
import { GenericCard } from "@/components/generic-card";
import { LastVerifiedBadge } from "@/components/last-verified-badge";
import { OverlapChart } from "@/components/overlap-visuals";
import {
  DEFAULT_SPENDING,
  SpendingControls,
  spendingInput,
  useWalletCards,
  type SpendingState,
} from "@/components/spending-controls";
import { Button } from "@/components/ui/button";
import { InlineNotice } from "@/components/ui/inline-notice";
import { Section, SectionStack } from "@/components/ui/section";
import { StatGrid, StatTile } from "@/components/ui/stat-tile";
import { ErrorBlock, LoadingBlock } from "@/components/ui/status-blocks";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/auth";
import { feeText } from "@rp/shared/card-format";
import { formatDate, formatUsd } from "@rp/shared/format";
import { nextHref } from "@rp/shared/next-card";
import { centsPerDollar, signedUsd, type FitResult } from "@rp/shared/recommendations";
import { useDebouncedValue } from "@/lib/use-debounced-value";

function tone(cents: number) {
  return cents > 0 ? "success" : cents < 0 ? "warning" : "default";
}

export function FitResultView({ result }: { result: FitResult }) {
  const gains = result.categories.filter((c) => c.gain_cents !== 0);
  return (
    <SectionStack>
      <StatGrid columns={4}>
        <StatTile
          label="Overlap"
          value={`${result.overlap_pct}%`}
          hint="of your spending it doesn't improve"
        />
        <StatTile
          label="Rewards it adds"
          value={signedUsd(result.marginal_rewards_cents)}
          tone={tone(result.marginal_rewards_cents)}
          hint="a year"
        />
        <StatTile
          label="After the annual fee"
          value={signedUsd(result.steady_state_net_cents)}
          tone={tone(result.steady_state_net_cents)}
          hint={`fee ${formatUsd(result.annual_fee_cents)}`}
        />
        <StatTile
          label="First year"
          value={signedUsd(result.first_year_net_cents)}
          tone={tone(result.first_year_net_cents)}
          hint={`with ${formatUsd(result.first_year_extras_cents)} in extras`}
        />
      </StatGrid>

      <Section title="Overlap with your cards" card>
        <OverlapChart result={result} />
      </Section>

      <Section title="Why" card>
        <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm">
          {result.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </Section>

      <Section title="Gains by category" card>
        {gains.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            It doesn&apos;t earn more than your current cards in any category.
          </p>
        ) : (
          <table className="w-full text-sm">
            <caption className="sr-only">Yearly value by category, now and with this card</caption>
            <thead className="text-left text-muted-foreground">
              <tr>
                <th scope="col" className="py-2 pr-3 font-medium">
                  Category
                </th>
                <th scope="col" className="hidden py-2 pr-3 text-right font-medium sm:table-cell">
                  Spend
                </th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">
                  Now
                </th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">
                  With it
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Change
                </th>
              </tr>
            </thead>
            <tbody>
              {gains.map((c) => (
                <tr key={c.category.slug} className="border-t">
                  <th scope="row" className="py-2 pr-3 text-left font-normal">
                    {c.category.name}
                    {c.best_before ? (
                      <span className="block text-xs text-muted-foreground">
                        now on {c.best_before}
                      </span>
                    ) : null}
                  </th>
                  <td className="hidden py-2 pr-3 text-right tabular-nums sm:table-cell">
                    {formatUsd(c.spend_cents)}
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">
                    {formatUsd(c.before_cents)}
                    <span className="block text-xs text-muted-foreground">
                      {centsPerDollar(c.before_cents, c.spend_cents)}
                    </span>
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">
                    {formatUsd(c.after_cents)}
                    <span className="block text-xs text-muted-foreground">
                      {centsPerDollar(c.after_cents, c.spend_cents)}
                    </span>
                  </td>
                  <td className="py-2 text-right font-medium tabular-nums">
                    {signedUsd(c.gain_cents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section title="First-year extras" card>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
          <dt className="text-muted-foreground">Sign-up bonus</dt>
          <dd>
            {result.signup_bonus_reachable === null
              ? "None listed"
              : `${formatUsd(result.signup_bonus_cents)}${
                  result.signup_bonus_reachable
                    ? ""
                    : " (more than you usually spend in the time allowed)"
                }`}
          </dd>
          <dt className="text-muted-foreground">Credits and awards</dt>
          <dd>{formatUsd(result.benefits_cents)} a year at your usage</dd>
          <dt className="text-muted-foreground">First-year fee</dt>
          <dd>{formatUsd(result.first_year_fee_cents)}</dd>
        </dl>
        {result.new_programs.length > 0 ? (
          <p className="mt-3 text-sm">
            New program: {result.new_programs.map((p) => p.name).join(", ")}
          </p>
        ) : null}
        {result.pooling_unlocks.map((p) => (
          <p key={p.user_card_id} className="mt-1 text-sm">
            Your {p.card_name} would earn {p.to_program.name} instead of {p.from_program.name} (
            {signedUsd(p.extra_cents)} a year).
          </p>
        ))}
      </Section>
    </SectionStack>
  );
}

/**
 * Compare a card: what one catalog card adds to the cards you hold, on your spending.
 * The card is `?card=<slug>`; `?category=<slug>` suggests cards strong there.
 */
export function FitView() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const slug = params.get("card") ?? "";
  const category = params.get("category") ?? "";
  const [spending, setSpending] = useState<SpendingState>(DEFAULT_SPENDING);
  const settled = useDebouncedValue(spending, 400);
  const input = spendingInput(settled);

  const catalog = useCatalogCards();
  const wallet = useWalletCards();
  const held = (wallet.data?.cards ?? [])
    .filter((c) => c.status === "open")
    .map((c) => c.card.slug);
  const card = catalog.data?.cards.find((c) => c.slug === slug);

  const setCard = (next: string) => {
    const query = new URLSearchParams(params.toString());
    query.set("tab", "compare");
    if (next) query.set("card", next);
    else query.delete("card");
    router.replace(`${pathname}?${query.toString()}`, { scroll: false });
  };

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
  const result = fit.data?.results[0];

  if (!slug) {
    return (
      <Section
        title="Compare a card with yours"
        description="Pick any card to see what it would add to the cards you already have, on your own spending."
        card
      >
        <CardPicker onPick={setCard} category={category} exclude={held} />
      </Section>
    );
  }

  return (
    <SectionStack>
      <div className="flex flex-col gap-5 rounded-xl bg-card p-5 shadow-xs ring-1 ring-foreground/8 sm:flex-row sm:items-center">
        {card ? (
          <div className="w-full max-w-56 shrink-0">
            <GenericCard
              name={card.name}
              issuer={card.issuer}
              network={card.network}
              color={card.color}
              annualFeeCents={card.annual_fee_cents}
              size="md"
            />
          </div>
        ) : null}
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <h2 className="text-lg font-semibold">{card?.name ?? "This card"} with your cards</h2>
          {card ? (
            <p className="text-sm text-muted-foreground">
              {card.issuer} · {feeText(card.annual_fee_cents)}
            </p>
          ) : null}
          {card ? <LastVerifiedBadge date={card.last_verified_on} /> : null}
          <div className="mt-1 flex flex-wrap gap-2">
            <Button
              variant="outline"
              className="pointer-coarse:h-11"
              onClick={() => {
                setCard("");
              }}
            >
              Choose another card
            </Button>
            <Button asChild variant="ghost" className="pointer-coarse:h-11">
              <Link href={`/cards/${slug}`}>Card details</Link>
            </Button>
            <Button asChild variant="ghost" className="pointer-coarse:h-11">
              <Link href={nextHref({ tab: "what-if", add: slug })}>Try it in What if</Link>
            </Button>
          </div>
        </div>
      </div>

      <SpendingControls value={spending} onChange={setSpending} />
      {"error" in input && spending.source === "profile" ? (
        <InlineNotice>{input.error}</InlineNotice>
      ) : null}

      {fit.isPending && body !== null ? (
        <LoadingBlock variant="tiles" rows={4} label="Comparing" />
      ) : fit.isError ? (
        <ErrorBlock onRetry={() => void fit.refetch()} retrying={fit.isFetching}>
          {errorMessage(fit.error)}
        </ErrorBlock>
      ) : result && fit.data ? (
        <div className="flex flex-col gap-6" aria-busy={fit.isFetching}>
          <p className="text-sm text-muted-foreground">
            For {fit.data.member.name}, on {formatUsd(fit.data.spend_cents)} of{" "}
            {fit.data.spending_source === "profile" ? "yearly budget" : "spending"} from{" "}
            {formatDate(fit.data.period_start)} to {formatDate(fit.data.period_end)}.
          </p>
          {fit.data.spend_cents === 0 ? (
            <InlineNotice
              title="No spending to compare yet"
              action={
                <Button asChild size="sm" variant="outline">
                  <Link href="/spending">Add spending</Link>
                </Button>
              }
            >
              Add your spending, or switch to a yearly budget above.
            </InlineNotice>
          ) : null}
          <FitResultView result={result} />
          <p className="text-xs text-muted-foreground">{fit.data.disclaimers.join(" ")}</p>
        </div>
      ) : null}
    </SectionStack>
  );
}
