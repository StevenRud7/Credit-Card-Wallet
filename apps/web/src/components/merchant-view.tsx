"use client";

import { ApiError, unwrap } from "@rp/api-client";
import { useQuery } from "@tanstack/react-query";
import { SearchX, Store } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";

import { ReportCodingForm } from "@/components/report-coding";
import { ReportDataButton } from "@/components/report-data";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Section, SectionStack } from "@/components/ui/section";
import { LoadingBlock } from "@/components/ui/status-blocks";
import { api } from "@/lib/api";
import { formatDate } from "@rp/shared/format";
import { useHydrated } from "@/lib/use-hydrated";

const CONFIDENCE: Record<"high" | "medium" | "low", string> = {
  high: "High confidence",
  medium: "Medium confidence",
  low: "Low confidence",
};

/** How a merchant is believed to code, where that comes from, and confirmed codings. */
export function MerchantView() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;
  const [reporting, setReporting] = useState(false);
  const hydrated = useHydrated();
  const merchant = useQuery({
    queryKey: ["catalog", "merchant", slug],
    queryFn: () =>
      unwrap(api.GET("/api/v1/catalog/merchants/{slug}", { params: { path: { slug } } })),
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
  });

  // Late-hydrating (reads the URL): keep the first client render equal to the server's.
  if (!hydrated || merchant.isPending) {
    return <LoadingBlock variant="panel" label="Loading the merchant" />;
  }
  if (merchant.isError) {
    const missing = merchant.error instanceof ApiError && merchant.error.status === 404;
    return (
      <EmptyState
        icon={missing ? SearchX : Store}
        title={missing ? "We don't know that merchant" : "We couldn't load this merchant"}
        action={
          <Button asChild>
            <Link href="/coverage">Which card for a store?</Link>
          </Button>
        }
      />
    );
  }
  const m = merchant.data;
  return (
    <div className="flex max-w-3xl flex-col">
      <PageHeader
        eyebrow={
          <Link href="/coverage" className="underline-offset-4 hover:underline">
            Coverage
          </Link>
        }
        title={m.name}
        description={m.aliases.length > 0 ? `Also known as ${m.aliases.join(", ")}` : undefined}
      />
      <SectionStack>
        <Section title="How it usually codes" card>
          <div className="flex flex-col gap-2 text-sm">
            <p className="flex flex-wrap items-center gap-2">
              <span className="text-lg font-medium">{m.default_category.name}</span>
              <Badge variant="secondary">{CONFIDENCE[m.confidence]}</Badge>
            </p>
            {m.source ? <p className="text-muted-foreground">Source: {m.source}</p> : null}
            <p className="text-muted-foreground">{m.disclaimer}</p>
          </div>
        </Section>

        <Section title="Confirmed on specific cards" card>
          <div className="flex flex-col gap-3 text-sm">
            {m.codings.length === 0 ? (
              <p className="text-muted-foreground">
                No confirmed reports yet. If a purchase here earned a different category on your
                card, let us know.
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {m.codings.map((c) => (
                  <li
                    key={`${c.card?.slug ?? ""}-${c.network?.slug ?? ""}-${c.category.slug}`}
                    className="flex flex-wrap items-baseline gap-x-2"
                  >
                    <span className="font-medium">
                      {c.card ? (
                        <Link href={`/cards/${c.card.slug}`} className="underline">
                          {c.card.name}
                        </Link>
                      ) : (
                        `Any ${c.network?.name ?? ""} card`
                      )}
                    </span>
                    <span>codes as {c.category.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {c.report_count === 1 ? "1 report" : `${c.report_count} reports`} · confirmed{" "}
                      {formatDate(c.confirmed_on)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {reporting ? (
              <div className="rounded-lg p-4 ring-1 ring-foreground/8">
                <ReportCodingForm
                  merchant={{ slug: m.slug, name: m.name }}
                  onDone={() => {
                    setReporting(false);
                  }}
                />
              </div>
            ) : (
              <div>
                <Button
                  variant="outline"
                  className="pointer-coarse:h-11"
                  onClick={() => {
                    setReporting(true);
                  }}
                >
                  Report how this coded
                </Button>
              </div>
            )}
          </div>
        </Section>

        <div className="flex flex-col items-start">
          <ReportDataButton entityType="merchant" slug={m.slug} name={m.name} />
        </div>
      </SectionStack>
    </div>
  );
}
