"use client";

import { unwrap } from "@rp/api-client";
import { useQuery } from "@tanstack/react-query";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import Link from "next/link";

import { useWalletCards } from "@/components/spending-controls";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { useMe } from "@/lib/auth";
import { basisText } from "@rp/shared/compare";
import { compareTwoHref, fitVerdict, rateLine, rateOverlapText } from "@rp/shared/compare-view";
import { compareHref } from "@rp/shared/next-card";

/** Your cards that out-earn the candidate, biggest gap first. */
function worseLines(rates: Parameters<typeof rateLine>[0][], limit: number): string[] {
  return rates
    .filter((r) => r.verdict === "worse" && r.your_best)
    .sort((a, b) => Number(a.edge_cents_per_dollar) - Number(b.edge_cents_per_dollar))
    .slice(0, limit)
    .map(rateLine);
}

/**
 * The card detail's "Compared with your cards": the verdict, the reward overlap and the
 * top rate differences, naming your card. Rates compare even with no spending logged.
 * Signed-in users only; hidden when you already hold the card.
 */
export function CardCompareSummary({ slug }: { slug: string }) {
  const me = useMe();
  const wallet = useWalletCards();
  const signedIn = Boolean(me.data);
  const holds = (wallet.data?.cards ?? []).some((c) => c.status === "open" && c.card.slug === slug);
  const fit = useQuery({
    queryKey: ["recommendations", "fit", "summary", slug],
    queryFn: () =>
      unwrap(
        api.POST("/api/v1/recommendations/fit", {
          body: { card_slugs: [slug], usage_pct: 50, basis: "auto" },
        }),
      ),
    enabled: signedIn && wallet.isSuccess && !holds,
  });
  if (!signedIn || holds || fit.isError) return null;
  const result = fit.data?.results[0];

  return (
    <section
      aria-labelledby="compare-summary"
      className="flex flex-col gap-4 rounded-xl bg-card p-5 text-sm shadow-xs ring-1 ring-foreground/8"
    >
      <h2 id="compare-summary" className="text-lg font-semibold">
        Compared with your cards
      </h2>
      {!result || !fit.data ? (
        <div className="flex flex-col gap-2" aria-label="Comparing">
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-4 w-3/5" />
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-1">
            <p className="text-base font-semibold">{fitVerdict(result).title}</p>
            <p>{rateOverlapText(result)}</p>
            <p className="text-xs text-muted-foreground">{basisText(fit.data.spending_basis)}</p>
          </div>
          <ul className="flex flex-col gap-1">
            {result.rates
              .filter((r) => r.verdict === "better")
              .sort((a, b) => Number(b.edge_cents_per_dollar) - Number(a.edge_cents_per_dollar))
              .slice(0, 3)
              .map((r) => (
                <li key={r.category.slug} className="flex gap-2">
                  <ArrowUpRight
                    aria-label="Earns more"
                    className="mt-0.5 size-4 shrink-0 text-success"
                  />
                  <span>{rateLine(r)}</span>
                </li>
              ))}
            {worseLines(result.rates, 2).map((line) => (
              <li key={line} className="flex gap-2 text-muted-foreground">
                <ArrowDownRight
                  aria-label="Earns less"
                  className="mt-0.5 size-4 shrink-0 text-warning"
                />
                <span>{line}</span>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button asChild className="pointer-coarse:h-11">
              <Link href={compareHref(slug)}>Full comparison</Link>
            </Button>
            <Button asChild variant="outline" className="pointer-coarse:h-11">
              <Link href={compareTwoHref(slug)}>Compare with another card</Link>
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
