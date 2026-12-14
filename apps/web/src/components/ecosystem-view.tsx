"use client";

import { unwrap, type components } from "@rp/api-client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { MemberSelect } from "@/components/spending-controls";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/auth";
import { formatUsd } from "@/lib/format";
import { CONFIDENCE, SHARING_SCOPE } from "@/lib/recommendations";

type Sharing = components["schemas"]["HouseholdSharing"];

/** Who can receive a program's points, in plain words. */
export function SharingText({ sharing }: { sharing: Sharing | null }) {
  if (!sharing) return <span className="text-muted-foreground">Not researched yet.</span>;
  return (
    <span>
      <span className="font-medium">{SHARING_SCOPE[sharing.scope]}</span>
      {sharing.max_recipients ? ` (up to ${sharing.max_recipients})` : ""}
      {sharing.allowed && !sharing.fee_free && sharing.fee ? `, fee: ${sharing.fee}` : ""}.
      {sharing.conditions ? (
        <span className="block text-muted-foreground">{sharing.conditions}</span>
      ) : null}
      <span className="block text-xs text-muted-foreground">
        {CONFIDENCE[sharing.confidence]}
        {sharing.sources.map((url, i) => (
          <a key={url} href={url} rel="noopener noreferrer" className="ml-2 underline">
            source {i + 1}
          </a>
        ))}
      </span>
    </span>
  );
}

export function EcosystemView() {
  const [memberId, setMemberId] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ["recommendations", "ecosystem", memberId],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/recommendations/ecosystem", {
          params: { query: memberId ? { member_id: memberId } : {} },
        }),
      ),
    placeholderData: keepPreviousData,
  });

  return (
    <div className="flex flex-col gap-6">
      <MemberSelect value={memberId} onChange={setMemberId} id="eco-member" />
      {query.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : query.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(query.error)}
        </p>
      ) : (
        <div className="flex flex-col gap-6" aria-busy={query.isFetching}>
          <dl className="grid grid-cols-2 gap-3 md:max-w-md">
            <div className="rounded-lg border p-3">
              <dt className="text-xs text-muted-foreground">Yearly rewards</dt>
              <dd className="text-lg font-semibold tabular-nums">
                {formatUsd(query.data.rewards_cents)}
              </dd>
            </div>
            <div className="rounded-lg border p-3">
              <dt className="text-xs text-muted-foreground">Of which pooling adds</dt>
              <dd className="text-lg font-semibold tabular-nums">
                {formatUsd(query.data.pooling_value_cents)}
              </dd>
            </div>
          </dl>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2 className="text-base font-semibold">Your programs</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {query.data.programs.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No open cards yet.{" "}
                  <Link href="/wallet" className="underline">
                    Add cards to your wallet
                  </Link>
                </p>
              ) : (
                <ul className="flex flex-col gap-4 text-sm">
                  {query.data.programs.map((p) => (
                    <li key={p.program.slug} className="flex flex-col gap-1">
                      <span className="font-medium">
                        {p.program.name}{" "}
                        <span className="font-normal text-muted-foreground">
                          ({p.cpp}¢ per point)
                        </span>
                      </span>
                      <span>
                        Earned by:{" "}
                        {p.cards
                          .map((c) => (c.member ? `${c.name} (${c.member})` : c.name))
                          .join(", ")}
                      </span>
                      <span>
                        Points sharing: <SharingText sharing={p.household_sharing} />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2 className="text-base font-semibold">Pooling in effect</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {query.data.links.length === 0 ? (
                <p className="text-sm text-muted-foreground">None of your cards pool right now.</p>
              ) : (
                <ul className="flex flex-col gap-2 text-sm">
                  {query.data.links.map((l) => (
                    <li key={l.card.id}>
                      <span className="font-medium">{l.card.name}</span> earns {l.into_program.name}{" "}
                      instead of {l.from_program.name}, thanks to{" "}
                      {l.via.map((v) => `${v.name} (${v.member})`).join(" or ")}.
                      {l.household ? (
                        <Badge variant="secondary" className="ml-2">
                          Household link
                        </Badge>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2 className="text-base font-semibold">Opportunities</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {query.data.opportunities.length === 0 ? (
                <p className="text-sm text-muted-foreground">No pooling left to unlock.</p>
              ) : (
                <ul className="flex flex-col gap-3 text-sm">
                  {query.data.opportunities.map((o) => (
                    <li key={`${o.card.id}-${o.into_program.slug}`}>
                      Adding{" "}
                      {o.needs_any.map((c, i) => (
                        <span key={c.slug}>
                          {i > 0 ? " or " : ""}
                          <Link href={`/cards/${c.slug}`} className="underline">
                            {c.name}
                          </Link>
                        </span>
                      ))}
                      {o.household_ok ? " (yours or a household member's)" : ""} would make your{" "}
                      {o.card.name} earn {o.into_program.name}:{" "}
                      <span className="font-medium">{formatUsd(o.extra_cents)} a year more</span>{" "}
                      from pooling alone.
                      <span className="mt-1 flex gap-3">
                        {o.needs_any.slice(0, 1).map((c) => (
                          <Link key={c.slug} href={`/fit?card=${c.slug}`} className="underline">
                            How would {c.name} fit me?
                          </Link>
                        ))}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
          <ul className="text-xs text-muted-foreground">
            {query.data.disclaimers.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
