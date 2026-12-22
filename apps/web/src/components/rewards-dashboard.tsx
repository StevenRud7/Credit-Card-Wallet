"use client";

import { unwrap, type components, type paths } from "@rp/api-client";
import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";
import { ArrowRight, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { bonusKey, CREDITS_KEY } from "@/components/card-trackers";
import { GenericCard } from "@/components/generic-card";
import { RewardsChart } from "@/components/rewards-chart";
import { SELECT_CLASS, TX_KEY } from "@/components/spending-form";
import { Button } from "@/components/ui/button";
import { InlineNotice } from "@/components/ui/inline-notice";
import { PageHeader } from "@/components/ui/page-header";
import { Section, SectionStack } from "@/components/ui/section";
import { StatGrid, StatTile } from "@/components/ui/stat-tile";
import { ErrorBlock, LoadingBlock } from "@/components/ui/status-blocks";
import { Checklist } from "@/components/ui/steps";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { WALLET_KEY } from "@/components/wallet-panel";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/auth";
import { formatDate, formatUsd, todayIso } from "@rp/shared/format";
import {
  activationAlerts,
  bonusAlerts,
  bonusCandidates,
  cardPicks,
  creditAlerts,
  isEstablished,
  onboardingSteps,
  sortAlerts,
  type Alert,
} from "@rp/shared/overview";
import { PLANNER_KEY } from "@rp/shared/planner";
import { capturePercent, rangeFor, type RangePreset } from "@rp/shared/rewards";
import { useHydrated } from "@/lib/use-hydrated";

type Summary = components["schemas"]["RewardsSummaryResponse"];
type Group = components["schemas"]["RewardGroup"];
type MissedItem = components["schemas"]["MissedItem"];
type Coverage = components["schemas"]["CoverageResponse"];
type SummaryQuery = NonNullable<paths["/api/v1/rewards/summary"]["get"]["parameters"]["query"]>;

// Under ["transactions"], so logging or editing spending refreshes the overview too.
const REWARDS_KEY = [...TX_KEY, "rewards"] as const;
const COVERAGE_KEY = [...REWARDS_KEY, "coverage"] as const;

const WELCOME =
  "Add your cards. See where they overlap and where they leave gaps. Know which card to use and which to get next.";

const RANGES: { value: RangePreset; label: string }[] = [
  { value: "6m", label: "Last 6 months" },
  { value: "12m", label: "Last 12 months" },
  { value: "ytd", label: "This year" },
  { value: "month", label: "This month" },
];

function Totals({ summary }: { summary: Summary }) {
  const t = summary.totals;
  const captured = capturePercent(t.earned_cents, t.optimal_cents);
  return (
    <StatGrid columns={4}>
      <StatTile
        label="Earned"
        value={formatUsd(t.earned_cents)}
        tone="success"
        hint={`on ${formatUsd(t.spend_cents)} of spending`}
      />
      <StatTile
        label="Missed"
        value={formatUsd(t.missed_cents)}
        tone={t.missed_cents > 0 ? "warning" : "default"}
        hint="vs. the best card you had"
      />
      <StatTile
        label="Captured"
        value={captured == null ? "None yet" : `${captured}%`}
        hint="of what your cards could earn"
      />
      <StatTile
        label="Unused credits"
        value={formatUsd(summary.unused_credits_cents)}
        tone={summary.unused_credits_cents > 0 ? "warning" : "default"}
        hint={
          <Link href="/wallet?tab=credits" className="underline underline-offset-2">
            Statement credits that reset unused
          </Link>
        }
      />
    </StatGrid>
  );
}

function Breakdown({ groups }: { groups: Group[] }) {
  if (groups.length === 0) {
    return <p className="text-sm text-muted-foreground">Nothing in this period.</p>;
  }
  const max = Math.max(1, ...groups.map((g) => g.optimal_cents));
  return (
    <ul className="flex flex-col gap-3">
      {groups.map((g) => (
        <li key={g.key} className="flex flex-col gap-1 text-sm">
          <span className="flex flex-wrap justify-between gap-x-2">
            <span className="font-medium">{g.label}</span>
            <span className="tabular-nums">
              {formatUsd(g.earned_cents)} earned
              {g.missed_cents > 0 ? (
                <span className="text-muted-foreground"> · {formatUsd(g.missed_cents)} missed</span>
              ) : null}
            </span>
          </span>
          <span
            className="flex h-2 overflow-hidden rounded-full bg-muted"
            role="img"
            aria-label={`${g.label}: ${formatUsd(g.earned_cents)} earned, ${formatUsd(g.missed_cents)} missed`}
          >
            <span
              className="bg-chart-earned"
              style={{ width: `${(Math.max(0, g.earned_cents) / max) * 100}%` }}
            />
            <span
              className="bg-chart-missed"
              style={{ width: `${(g.missed_cents / max) * 100}%` }}
            />
          </span>
        </li>
      ))}
    </ul>
  );
}

function useSummary(
  range: ReturnType<typeof rangeFor>,
  groupBy: SummaryQuery["group_by"],
  on = true,
) {
  return useQuery({
    queryKey: [...REWARDS_KEY, "summary", groupBy, range],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/rewards/summary", {
          params: { query: { ...range, group_by: groupBy } satisfies SummaryQuery },
        }),
      ),
    placeholderData: keepPreviousData,
    enabled: on,
  });
}

function GroupedBreakdown({
  range,
  groupBy,
}: {
  range: ReturnType<typeof rangeFor>;
  groupBy: "card" | "category";
}) {
  const query = useSummary(range, groupBy);
  if (query.isError) return <ErrorBlock>{errorMessage(query.error)}</ErrorBlock>;
  if (!query.data) return <LoadingBlock rows={4} label="Loading the breakdown" />;
  return <Breakdown groups={query.data.groups} />;
}

function EarnedVsMissed({
  summary,
  range,
}: {
  summary: Summary;
  range: ReturnType<typeof rangeFor>;
}) {
  const [view, setView] = useState("month");
  return (
    <Section
      title="Earned vs. missed"
      description="What your cards earned, and what the best card you had would have added."
      card
    >
      <Tabs value={view} onValueChange={setView} className="gap-4">
        <TabsList aria-label="Show by">
          <TabsTrigger value="month">By month</TabsTrigger>
          <TabsTrigger value="card">By card</TabsTrigger>
          <TabsTrigger value="category">By category</TabsTrigger>
        </TabsList>
        <TabsContent value="month">
          <RewardsChart groups={summary.groups} />
        </TabsContent>
        <TabsContent value="card">
          {view === "card" ? <GroupedBreakdown range={range} groupBy="card" /> : null}
        </TabsContent>
        <TabsContent value="category">
          {view === "category" ? <GroupedBreakdown range={range} groupBy="category" /> : null}
        </TabsContent>
      </Tabs>
    </Section>
  );
}

function MissedRow({ item }: { item: MissedItem }) {
  const used = item.card ? (item.card.nickname ?? item.card.name) : "no card recorded";
  const best = item.best_card ? (item.best_card.nickname ?? item.best_card.name) : "another card";
  return (
    <li className="flex flex-col gap-1 py-3 text-sm first:pt-0 last:pb-0">
      <span className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="font-medium">{item.merchant}</span>
        <span className="font-semibold text-warning tabular-nums">
          {formatUsd(item.missed_cents)} missed
        </span>
      </span>
      <span className="text-muted-foreground">
        {formatDate(item.occurred_on)} · {formatUsd(item.amount_cents)} · {item.category.name}
      </span>
      <span>
        You used {used} ({formatUsd(item.earned_cents)}). <strong>{best}</strong> would have earned{" "}
        {formatUsd(item.optimal_cents)}
        {item.reasons.length > 0 ? `: ${item.reasons.join(", ")}` : ""}.
      </span>
      {item.used_card_notes.length > 0 ? (
        <span className="text-xs text-muted-foreground">{item.used_card_notes.join(" · ")}</span>
      ) : null}
    </li>
  );
}

function BiggestMisses({ range }: { range: ReturnType<typeof rangeFor> }) {
  const [showAll, setShowAll] = useState(false);
  const missed = useQuery({
    queryKey: [...REWARDS_KEY, "missed", range],
    queryFn: () =>
      unwrap(api.GET("/api/v1/rewards/missed", { params: { query: { ...range, limit: 10 } } })),
    placeholderData: keepPreviousData,
  });
  const data = missed.data;
  const items = data ? (showAll ? data.items : data.items.slice(0, 3)) : [];
  const hidden = data ? data.items.length - 3 : 0;
  return (
    <Section
      title="Biggest misses"
      description="Purchases where another card you had would have earned more."
      card
    >
      {missed.isError ? (
        <ErrorBlock onRetry={() => void missed.refetch()} retrying={missed.isFetching}>
          {errorMessage(missed.error)}
        </ErrorBlock>
      ) : !data ? (
        <LoadingBlock rows={3} label="Loading your biggest misses" />
      ) : data.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nothing missed: every purchase was on the best card you had.
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          <ul className="flex flex-col divide-y" id="missed-list">
            {items.map((item) => (
              <MissedRow key={item.transaction_id} item={item} />
            ))}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
            <p className="text-xs text-muted-foreground">
              {data.missed_count} purchase{data.missed_count === 1 ? "" : "s"} missed{" "}
              {formatUsd(data.total_missed_cents)} in all. Compared with the best card you held that
              day, after caps you had used. Not financial advice.
            </p>
            {hidden > 0 ? (
              <Button
                variant="outline"
                size="sm"
                aria-expanded={showAll}
                aria-controls="missed-list"
                onClick={() => {
                  setShowAll((v) => !v);
                }}
              >
                {showAll ? "Show fewer" : `Show ${hidden} more`}
              </Button>
            ) : null}
          </div>
        </div>
      )}
    </Section>
  );
}

function UseTheseCards({ coverage }: { coverage: Coverage }) {
  const picks = cardPicks(coverage);
  if (picks.length === 0) return null;
  const cards = new Map(coverage.cards.map((c) => [c.id, c]));
  const fromSpending = coverage.top.length > 0;
  return (
    <Section
      title="Use these cards"
      description={
        fromSpending
          ? "The best card for where you spend the most."
          : "The best card in a few common categories. Log spending to tailor this."
      }
      actions={
        <Button asChild variant="ghost" size="sm">
          <Link href="/coverage">
            Full coverage <ArrowRight aria-hidden />
          </Link>
        </Button>
      }
      card
    >
      <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
        {picks.map((p) => {
          const card = cards.get(p.userCardId);
          return (
            <li key={p.categorySlug} className="flex min-h-14 items-center gap-3 py-2">
              <div className="w-16 shrink-0">
                {card ? (
                  <GenericCard
                    size="sm"
                    name={card.name}
                    issuer={card.issuer}
                    network={card.network}
                    color={card.color}
                    annualFeeCents={card.annual_fee_cents}
                  />
                ) : null}
              </div>
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="text-sm font-medium">{p.categoryName}</span>
                <span className="truncate text-sm text-muted-foreground">{p.cardName}</span>
              </div>
              <span className="shrink-0 text-right text-sm tabular-nums">
                <span className="font-semibold">{p.centsPerDollar}¢</span>
                <span className="block text-xs text-muted-foreground">per $1</span>
              </span>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function Alerts({ alerts }: { alerts: Alert[] }) {
  const [showAll, setShowAll] = useState(false);
  if (alerts.length === 0) return null;
  const hidden = alerts.length - 3;
  return (
    <Section
      title="Coming up"
      description="Things to do soon so you don't leave value behind."
      actions={
        hidden > 0 ? (
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={showAll}
            aria-controls="alerts-list"
            onClick={() => {
              setShowAll((v) => !v);
            }}
          >
            {showAll ? "Show fewer" : `Show all ${alerts.length}`}
          </Button>
        ) : null
      }
    >
      <ul className="flex flex-col gap-2" id="alerts-list">
        {(showAll ? alerts : alerts.slice(0, 3)).map((a) => (
          <li key={a.id}>
            {/* The action sits under the text, so phones keep the full width for reading. */}
            <InlineNotice tone={a.tone} title={a.title}>
              <span className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <span>{a.detail}</span>
                <Button
                  asChild
                  variant="outline"
                  size="sm"
                  className="shrink-0 pointer-coarse:min-h-11"
                >
                  <Link href={a.href}>{a.cta}</Link>
                </Button>
              </span>
            </InlineNotice>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** Timely alerts from the wallet (rotating quarters), credits and recent sign-up bonuses. */
function useAlerts(cards: components["schemas"]["WalletCard"][] | undefined): Alert[] {
  const today = todayIso();
  const credits = useQuery({
    queryKey: [...CREDITS_KEY, "overview"],
    queryFn: () => unwrap(api.GET("/api/v1/credits")),
    enabled: (cards?.length ?? 0) > 0,
  });
  const recent = cards ? bonusCandidates(cards, today) : [];
  const bonuses = useQueries({
    queries: recent.map((c) => ({
      queryKey: bonusKey(c.id),
      queryFn: () =>
        unwrap(
          api.GET("/api/v1/cards/{user_card_id}/signup-bonus", {
            params: { path: { user_card_id: c.id } },
          }),
        ),
    })),
  });
  return sortAlerts([
    ...activationAlerts(cards ?? [], today),
    ...creditAlerts(credits.data?.items ?? []),
    ...bonusAlerts(bonuses.flatMap((b) => (b.data ? [b.data] : []))),
  ]);
}

function GetStarted({
  cardCount,
  transactionCount,
  coverage,
}: {
  cardCount: number;
  transactionCount: number;
  coverage: Coverage | undefined;
}) {
  const profile = useQuery({
    queryKey: [...PLANNER_KEY, "profile", "overview"],
    queryFn: () => unwrap(api.GET("/api/v1/planner/profile")),
  });
  const applications = useQuery({
    queryKey: [...PLANNER_KEY, "applications", "overview"],
    queryFn: () => unwrap(api.GET("/api/v1/planner/applications")),
  });
  const steps = onboardingSteps({
    cardCount,
    transactionCount,
    coverageReady: (coverage?.categories ?? []).some((c) => c.spend_cents > 0),
    planStarted: Boolean(profile.data?.saved) || (applications.data?.applications.length ?? 0) > 0,
  });
  return <Checklist title="Get started" items={steps} />;
}

export function RewardsDashboard() {
  const [preset, setPreset] = useState<RangePreset>("6m");
  const range = rangeFor(preset, todayIso());

  const wallet = useQuery({
    queryKey: WALLET_KEY,
    queryFn: () => unwrap(api.GET("/api/v1/wallet/cards")),
  });
  const txCount = useQuery({
    queryKey: [...TX_KEY, "count"],
    queryFn: () => unwrap(api.GET("/api/v1/transactions", { params: { query: { limit: 1 } } })),
  });
  const cardCount = wallet.data?.cards.length ?? 0;
  const coverage = useQuery({
    queryKey: COVERAGE_KEY,
    queryFn: () => unwrap(api.GET("/api/v1/rewards/coverage")),
    enabled: cardCount > 0,
  });
  const transactionCount = txCount.data?.total_count ?? 0;
  const established = isEstablished({ cardCount, transactionCount });
  const monthly = useSummary(range, "month", established);
  const alerts = useAlerts(wallet.data?.cards);

  const hydrated = useHydrated();
  const loading = !hydrated || wallet.isPending || txCount.isPending;
  const failed = hydrated ? (wallet.error ?? txCount.error) : null;

  const header = (
    <PageHeader
      title={established ? "Overview" : "Welcome"}
      description={
        established
          ? "What your cards earned, what you missed, and what needs doing next."
          : WELCOME
      }
      actions={
        established ? (
          <Button asChild size="lg">
            <Link href="/spending">
              <Plus aria-hidden /> Log spending
            </Link>
          </Button>
        ) : null
      }
    />
  );

  if (failed) {
    return (
      <>
        <PageHeader title="Overview" />
        <ErrorBlock
          onRetry={() => {
            void wallet.refetch();
            void txCount.refetch();
          }}
          retrying={wallet.isFetching || txCount.isFetching}
        >
          {errorMessage(failed)}{" "}
          <Link href="/login" className="underline">
            Sign in
          </Link>
        </ErrorBlock>
      </>
    );
  }
  if (loading) {
    return (
      <>
        <PageHeader title="Overview" />
        <LoadingBlock variant="tiles" rows={4} label="Loading your overview" />
      </>
    );
  }

  const summary = monthly.data;
  return (
    <>
      {header}
      <SectionStack>
        {established ? (
          <Section
            title="Your rewards"
            description={
              summary
                ? `${formatDate(summary.date_from)} to ${formatDate(summary.date_to)}, at your point values.`
                : "Loading…"
            }
            actions={
              <select
                aria-label="Period"
                className={`${SELECT_CLASS} w-auto pointer-coarse:h-11`}
                value={preset}
                onChange={(e) => {
                  setPreset(e.target.value as RangePreset);
                }}
              >
                {RANGES.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            }
          >
            {monthly.isError ? (
              <ErrorBlock onRetry={() => void monthly.refetch()} retrying={monthly.isFetching}>
                {errorMessage(monthly.error)}
              </ErrorBlock>
            ) : summary ? (
              <>
                <Totals summary={summary} />
                {summary.unknown_card_count > 0 ? (
                  <InlineNotice
                    tone="info"
                    action={
                      <Button asChild variant="outline" size="sm">
                        <Link href="/spending?tab=history">Add the card</Link>
                      </Button>
                    }
                  >
                    {summary.unknown_card_count} purchase
                    {summary.unknown_card_count === 1 ? " has" : "s have"} no card recorded, so{" "}
                    {summary.unknown_card_count === 1 ? "it counts" : "they count"} as earning
                    nothing.
                  </InlineNotice>
                ) : null}
              </>
            ) : (
              <LoadingBlock variant="tiles" rows={4} label="Loading your rewards" />
            )}
          </Section>
        ) : (
          <GetStarted
            cardCount={cardCount}
            transactionCount={transactionCount}
            coverage={coverage.data}
          />
        )}
        <Alerts alerts={alerts} />
        {coverage.data ? <UseTheseCards coverage={coverage.data} /> : null}
        {established && summary ? (
          summary.totals.transaction_count === 0 ? (
            <InlineNotice tone="info" title="No spending in this period">
              Pick a longer period above, or log a purchase to see what you earned.
            </InlineNotice>
          ) : (
            <>
              <EarnedVsMissed summary={summary} range={range} />
              <BiggestMisses range={range} />
            </>
          )
        ) : null}
      </SectionStack>
    </>
  );
}
