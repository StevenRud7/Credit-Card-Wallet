"use client";

import { ApiError, unwrap } from "@rp/api-client";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";

import { ReportCodingForm } from "@/components/report-coding";
import { ReportDataButton } from "@/components/report-data";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";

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
  const merchant = useQuery({
    queryKey: ["catalog", "merchant", slug],
    queryFn: () =>
      unwrap(api.GET("/api/v1/catalog/merchants/{slug}", { params: { path: { slug } } })),
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
  });

  if (merchant.isPending) return <Skeleton className="h-64 w-full" />;
  if (merchant.isError) {
    const missing = merchant.error instanceof ApiError && merchant.error.status === 404;
    return (
      <p role="alert" className="text-sm text-destructive">
        {missing ? "We don't know that merchant." : "Couldn't load this merchant."}
      </p>
    );
  }
  const m = merchant.data;
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{m.name}</h1>
        {m.aliases.length > 0 ? (
          <p className="text-sm text-muted-foreground">Also known as {m.aliases.join(", ")}</p>
        ) : null}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2 className="text-base font-semibold">How it usually codes</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm">
          <p className="flex flex-wrap items-center gap-2">
            <span className="text-lg font-medium">{m.default_category.name}</span>
            <Badge variant="secondary">{CONFIDENCE[m.confidence]}</Badge>
          </p>
          {m.source ? <p className="text-muted-foreground">Source: {m.source}</p> : null}
          <p className="text-muted-foreground">{m.disclaimer}</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2 className="text-base font-semibold">Confirmed on specific cards</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          {m.codings.length === 0 ? (
            <p className="text-muted-foreground">
              No confirmed reports yet. If a purchase here earned a different category on your card,
              let us know.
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
            <div className="rounded-lg border p-3">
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
                size="sm"
                onClick={() => {
                  setReporting(true);
                }}
              >
                Report how this coded
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <ReportDataButton entityType="merchant" slug={m.slug} name={m.name} />
    </div>
  );
}
