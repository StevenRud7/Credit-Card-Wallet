"use client";

import { unwrap } from "@rp/api-client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { CircleOff, CreditCard, Equal, TriangleAlert, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";

import { BestCardLookup } from "@/components/best-card-lookup";
import { CardSwatch } from "@/components/card-swatch";
import { CoverageMap } from "@/components/coverage-map";
import { EcosystemView } from "@/components/ecosystem-view";
import { MemberPicker, useHouseholdMembers } from "@/components/member-picker";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { InlineNotice } from "@/components/ui/inline-notice";
import { Section, SectionStack } from "@/components/ui/section";
import { ErrorBlock, LoadingBlock } from "@/components/ui/status-blocks";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/auth";
import {
  COVERAGE_KEY,
  coverageRows,
  hasSpending,
  listing,
  neverWins,
  overlapGroups,
  rateText,
  type Coverage,
  type CoverageCard,
} from "@rp/shared/coverage";
import { formatDate, formatUsd } from "@rp/shared/format";
import { findCardHref } from "@rp/shared/next-card";
import { cn } from "@/lib/utils";

function Panel({
  icon: Icon,
  title,
  count,
  tone,
  children,
}: {
  icon: LucideIcon;
  title: string;
  count: number;
  tone: "default" | "warning";
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-card p-5 text-card-foreground shadow-xs ring-1 ring-foreground/8">
      <h3 className="flex items-center gap-2 font-semibold">
        <span
          className={cn(
            "flex size-8 items-center justify-center rounded-lg",
            tone === "warning" && count > 0
              ? "bg-warning-soft text-warning"
              : "bg-muted text-muted-foreground",
          )}
        >
          <Icon aria-hidden="true" className="size-4" />
        </span>
        {title}
        <span className="ml-auto text-sm font-medium text-muted-foreground tabular-nums">
          {count}
        </span>
      </h3>
      {children}
    </div>
  );
}

function Swatches({ ids, cards }: { ids: readonly string[]; cards: Map<string, CoverageCard> }) {
  return (
    <span className="flex shrink-0 items-start self-start -space-x-3 pt-0.5">
      {ids.slice(0, 4).map((id) => {
        const card = cards.get(id);
        return card ? (
          <CardSwatch
            key={id}
            issuer={card.issuer}
            color={card.color}
            name={card.name}
            annualFeeCents={card.annual_fee_cents}
          />
        ) : null;
      })}
    </span>
  );
}

const PANEL_LIMIT = 4;

function ShowMore({
  open,
  total,
  onToggle,
}: {
  open: boolean;
  total: number;
  onToggle: () => void;
}) {
  if (total <= PANEL_LIMIT) return null;
  return (
    <Button
      variant="ghost"
      size="sm"
      className="-ml-2 self-start pointer-coarse:h-11"
      aria-expanded={open}
      onClick={onToggle}
    >
      {open ? "Show fewer" : `Show all ${total}`}
    </Button>
  );
}

function Summary({ data }: { data: Coverage }) {
  const [allOverlaps, setAllOverlaps] = useState(false);
  const [allGaps, setAllGaps] = useState(false);
  const cards = new Map(data.cards.map((c) => [c.id, c]));
  const groups = overlapGroups(data);
  const gaps = coverageRows(data).filter((r) => r.status === "gap");
  const idle = neverWins(data);
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <Panel icon={Equal} title="Cards doubling up" count={groups.length} tone="default">
        {groups.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            None: every category has one clear best card.
          </p>
        ) : (
          <ul className="flex flex-col gap-4 text-sm">
            {(allOverlaps ? groups : groups.slice(0, PANEL_LIMIT)).map((g) => (
              <li key={g.cardIds.join("|")} className="flex gap-3">
                <Swatches ids={g.cardIds} cards={cards} />
                <div className="min-w-0">
                  <p>
                    <span className="font-medium">{listing(g.cardNames)}</span> earn the same on{" "}
                    {listing(g.categories)}.
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {g.catchAllOnly
                      ? "Each earns its everywhere rate there, so any of them works."
                      : "Use either one: you don't need both for these."}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
        <ShowMore
          open={allOverlaps}
          total={groups.length}
          onToggle={() => {
            setAllOverlaps(!allOverlaps);
          }}
        />
      </Panel>

      <Panel icon={TriangleAlert} title="Gaps" count={gaps.length} tone="warning">
        {gaps.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            None: a card earns at least {rateText(data.gap_threshold)} per $1 everywhere.
          </p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              None of your cards earns {rateText(data.gap_threshold)} per $1 or more here.
            </p>
            <ul className="flex flex-col gap-3 text-sm">
              {(allGaps ? gaps : gaps.slice(0, PANEL_LIMIT)).map((g) => (
                <li key={g.slug} className="flex flex-col gap-0.5">
                  <span className="font-medium">
                    {g.name}
                    {g.spendCents > 0 ? (
                      <span className="font-normal text-muted-foreground">
                        {" "}
                        · {formatUsd(g.spendCents)} a year
                      </span>
                    ) : null}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {g.best && g.best.cents_per_dollar !== "0"
                      ? `Best you have: ${g.best.name}, ${rateText(g.best.cents_per_dollar)} per $1`
                      : "None of your cards earns anything here"}
                  </span>
                  <Link
                    href={findCardHref(g.slug)}
                    className="inline-flex min-h-9 items-center self-start font-medium text-primary underline-offset-4 hover:underline pointer-coarse:min-h-11"
                  >
                    Find a card for {g.name}
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
        <ShowMore
          open={allGaps}
          total={gaps.length}
          onToggle={() => {
            setAllGaps(!allGaps);
          }}
        />
      </Panel>

      <Panel icon={CircleOff} title="Cards that never win" count={idle.length} tone="warning">
        {idle.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            None: each of your cards is the best somewhere.
          </p>
        ) : (
          <ul className="flex flex-col gap-4 text-sm">
            {idle.map((c) => {
              const card = cards.get(c.user_card_id);
              return (
                <li key={c.user_card_id} className="flex gap-3">
                  {card ? (
                    <CardSwatch
                      issuer={card.issuer}
                      color={card.color}
                      name={card.name}
                      annualFeeCents={card.annual_fee_cents}
                      className="mt-0.5 self-start"
                    />
                  ) : null}
                  <div className="min-w-0">
                    <p className="font-medium">{c.name}</p>
                    {c.annual_fee_cents > 0 ? (
                      <p className="mt-0.5 text-warning">
                        Costs {formatUsd(c.annual_fee_cents)} a year but isn&apos;t your best card
                        in any category. Check that its credits and perks are worth it.
                      </p>
                    ) : (
                      <p className="mt-0.5 text-muted-foreground">
                        Not your best card anywhere. It has no annual fee, so it costs nothing to
                        keep.
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}

/** The API's "use X for Y" lines for your top categories. */
function TopPicks({ data }: { data: Coverage }) {
  const lines = data.reasons.filter((r) => r.includes(": use "));
  if (lines.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1.5 text-sm">
      {lines.map((line) => (
        <li key={line} className="flex gap-2">
          <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-primary" />
          {line}.
        </li>
      ))}
    </ul>
  );
}

/**
 * The Coverage page: which card to use, where your cards overlap and where they leave
 * gaps, and how your points pool.
 */
export function CoverageView() {
  const [memberId, setMemberId] = useState("");
  const query = useQuery({
    queryKey: [...COVERAGE_KEY, memberId || null],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/rewards/coverage", {
          params: { query: memberId ? { member_id: memberId } : {} },
        }),
      ),
    placeholderData: keepPreviousData,
    // Adding or closing a card changes coverage: always check when the page opens.
    refetchOnMount: "always",
  });

  const household = (useHouseholdMembers().data?.members.length ?? 0) > 1;
  const picker = household ? (
    <div className="w-full sm:w-64">
      <MemberPicker id="coverage-member" label="Showing" value={memberId} onChange={setMemberId} />
    </div>
  ) : null;

  if (query.isPending) {
    return (
      <SectionStack>
        <LoadingBlock variant="panel" label="Loading your coverage" />
        <LoadingBlock rows={5} label="Loading your coverage map" />
      </SectionStack>
    );
  }
  if (query.isError) {
    return (
      <ErrorBlock onRetry={() => void query.refetch()} retrying={query.isFetching}>
        {errorMessage(query.error)}
      </ErrorBlock>
    );
  }
  const data = query.data;
  if (data.cards.length === 0) {
    return (
      <div className="flex flex-col gap-6">
        {picker}
        <EmptyState
          icon={CreditCard}
          title={
            memberId
              ? `No open cards for ${data.member.name}`
              : "Add your cards to see your coverage"
          }
          action={
            <Button asChild size="lg">
              <Link href="/wallet?add=1">Add a card</Link>
            </Button>
          }
          secondaryAction={
            <Button asChild size="lg" variant="outline">
              <Link href="/next?tab=browse">Browse cards</Link>
            </Button>
          }
        >
          Once your cards are in, this page shows the best card for each kind of purchase, where
          your cards double up, and the categories none of them covers well.
        </EmptyState>
      </div>
    );
  }

  return (
    <SectionStack>
      {picker}
      <Section
        title="Which card for…?"
        description="Search a store or pick a category. We rank your cards for it, counting caps you've used and activations."
        card
      >
        <BestCardLookup cards={data.cards} />
      </Section>

      <Section
        title="Your coverage map"
        description={`What each card earns per $1 in each category, ${
          hasSpending(data) ? "most spending first" : "for every category"
        }. The best card is highlighted.`}
      >
        {hasSpending(data) ? null : (
          <InlineNotice
            title="No spending yet"
            action={
              <Button asChild size="sm" variant="outline">
                <Link href="/spending">Add spending</Link>
              </Button>
            }
          >
            Every category is shown in the usual order. Add your spending to sort them by what you
            spend most on and see what the best card adds each year.
          </InlineNotice>
        )}
        <TopPicks data={data} />
        <CoverageMap data={data} />
      </Section>

      <Section
        title="What stands out"
        description="Cards that cover the same ground, categories none of them covers well, and cards that never come out on top."
      >
        <Summary data={data} />
      </Section>

      <Section
        id="points-pooling"
        title="Points pooling"
        description="The programs your cards earn into, the pooling working for you (including through household members' cards), and pooling you could unlock."
      >
        <EcosystemView memberId={memberId} />
      </Section>

      <p className="text-xs text-muted-foreground">
        Based on {household ? `${data.member.name}'s ` : "your "}spending from{" "}
        {formatDate(data.period_start)} to {formatDate(data.period_end)}, with the cap room left
        today. {data.disclaimers.join(" ")}
      </p>
    </SectionStack>
  );
}
