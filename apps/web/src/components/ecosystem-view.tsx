"use client";

import { unwrap, type components } from "@rp/api-client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link2, Sparkles } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { StatGrid, StatTile } from "@/components/ui/stat-tile";
import { ErrorBlock, LoadingBlock } from "@/components/ui/status-blocks";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/auth";
import { formatUsd } from "@rp/shared/format";
import { compareHref } from "@rp/shared/next-card";
import { CONFIDENCE, SHARING_SCOPE } from "@rp/shared/recommendations";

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
        <span className="mt-0.5 block text-muted-foreground">{sharing.conditions}</span>
      ) : null}
      <span className="mt-0.5 block text-xs [overflow-wrap:anywhere] text-muted-foreground">
        {CONFIDENCE[sharing.confidence]}
        {sharing.sources.map((url, i) => (
          <a
            key={url}
            href={url}
            rel="noopener noreferrer"
            className="ml-2 underline underline-offset-2"
          >
            source {i + 1}
          </a>
        ))}
      </span>
    </span>
  );
}

const PANEL = "rounded-xl bg-card p-5 text-card-foreground shadow-xs ring-1 ring-foreground/8";

/**
 * Points pooling (the ecosystem view): the programs your cards earn, the pooling working
 * for you (including through household members' cards), and pooling you could unlock.
 */
export function EcosystemView({ memberId }: { memberId: string }) {
  const query = useQuery({
    queryKey: ["recommendations", "ecosystem", memberId || null],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/recommendations/ecosystem", {
          params: { query: memberId ? { member_id: memberId } : {} },
        }),
      ),
    placeholderData: keepPreviousData,
  });

  if (query.isPending) return <LoadingBlock variant="panel" label="Loading your programs" />;
  if (query.isError) {
    return (
      <ErrorBlock onRetry={() => void query.refetch()} retrying={query.isFetching}>
        {errorMessage(query.error)}
      </ErrorBlock>
    );
  }
  const data = query.data;
  return (
    <div className="flex flex-col gap-4" aria-busy={query.isFetching}>
      <StatGrid columns={2} className="lg:max-w-xl">
        <StatTile
          label="Yearly rewards"
          value={formatUsd(data.rewards_cents)}
          hint="on your last 12 months of spending"
        />
        <StatTile
          label="Pooling adds"
          value={formatUsd(data.pooling_value_cents)}
          tone={data.pooling_value_cents > 0 ? "success" : "default"}
          hint="of that, from cards that pool points"
        />
      </StatGrid>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className={PANEL}>
          <h3 className="font-semibold">Your programs</h3>
          <ul className="mt-3 flex flex-col divide-y text-sm">
            {data.programs.map((p) => (
              <li key={p.program.slug} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
                <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="font-medium">{p.program.name}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {p.cpp}¢ per point
                  </span>
                </span>
                <span className="text-muted-foreground">
                  Earned by{" "}
                  {p.cards.map((c) => (c.member ? `${c.name} (${c.member})` : c.name)).join(", ")}
                </span>
                {p.kind !== "cash" ? (
                  <span>
                    <span className="text-muted-foreground">Sharing points: </span>
                    <SharingText sharing={p.household_sharing} />
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-col gap-4">
          <div className={PANEL}>
            <h3 className="flex items-center gap-2 font-semibold">
              <Link2 aria-hidden="true" className="size-4 text-muted-foreground" />
              Pooling in effect
            </h3>
            {data.links.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">
                None of your cards pool points right now.
              </p>
            ) : (
              <ul className="mt-3 flex flex-col gap-3 text-sm">
                {data.links.map((l) => (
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
          </div>

          <div className={PANEL}>
            <h3 className="flex items-center gap-2 font-semibold">
              <Sparkles aria-hidden="true" className="size-4 text-muted-foreground" />
              Pooling you could unlock
            </h3>
            {data.opportunities.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">No pooling left to unlock.</p>
            ) : (
              <ul className="mt-3 flex flex-col gap-4 text-sm">
                {data.opportunities.map((o) => (
                  <li key={`${o.card.id}-${o.into_program.slug}`} className="flex flex-col gap-1">
                    <span>
                      Adding{" "}
                      {o.needs_any.map((c, i) => (
                        <span key={c.slug}>
                          {i > 0 ? " or " : ""}
                          <Link href={`/cards/${c.slug}`} className="underline underline-offset-2">
                            {c.name}
                          </Link>
                        </span>
                      ))}
                      {o.household_ok ? " (yours or a household member's)" : ""} would make your{" "}
                      {o.card.name} earn {o.into_program.name}:{" "}
                      <span className="font-medium text-success">
                        {formatUsd(o.extra_cents)} a year more
                      </span>{" "}
                      from pooling alone.
                    </span>
                    {o.needs_any.slice(0, 1).map((c) => (
                      <Link
                        key={c.slug}
                        href={compareHref(c.slug)}
                        className="inline-flex min-h-9 items-center self-start font-medium text-primary underline-offset-4 hover:underline pointer-coarse:min-h-11"
                      >
                        Compare {c.name} with my cards
                      </Link>
                    ))}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
