"use client";

import { unwrap, type components } from "@rp/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Ticket } from "lucide-react";
import Link from "next/link";
import { useState, type SyntheticEvent } from "react";

import { Field } from "@/components/auth-forms";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { InlineNotice } from "@/components/ui/inline-notice";
import { ErrorBlock, LoadingBlock } from "@/components/ui/status-blocks";
import { api } from "@/lib/api";
import { errorMessage, formText } from "@/lib/auth";
import { NOT_FINANCIAL_ADVICE, VERIFY_WITH_ISSUER } from "@rp/shared/disclaimers";
import { centsToInput, formatDate, formatUsd, parseDollarsToCents } from "@rp/shared/format";
import {
  BONUS_STATUS_LABEL,
  daysText,
  frequencyText,
  percentOf,
  signedUsd,
} from "@rp/shared/trackers";

type FeeWindow = components["schemas"]["FeeWindowOut"];
type CardCredits = components["schemas"]["CardCreditsResponse"];
type Credit = components["schemas"]["CreditOut"];
type Bonus = components["schemas"]["SignupBonusResponse"];
type BonusIn = components["schemas"]["SignupBonusIn"];

export const CREDITS_KEY = ["credits"] as const;
export const feeKey = (id: string) => ["cards", id, "fee-check"] as const;
export const creditsKey = (id: string) => [...CREDITS_KEY, "card", id] as const;
export const bonusKey = (id: string) => ["cards", id, "signup-bonus"] as const;

function Loading({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (error) {
    return <ErrorBlock onRetry={onRetry}>{errorMessage(error)}</ErrorBlock>;
  }
  return <LoadingBlock variant="panel" label="Loading" />;
}

function Reasons({ items }: { items: string[] }) {
  return (
    <ul className="list-disc space-y-1 pl-5 text-sm">
      {items.map((r) => (
        <li key={r}>{r}</li>
      ))}
    </ul>
  );
}

function Meter({ value, label }: { value: number; label: string }) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      className="h-2 w-full overflow-hidden rounded-full bg-muted"
    >
      <div className="h-full rounded-full bg-primary" style={{ width: `${String(value)}%` }} />
    </div>
  );
}

// ---- fee check ----

function WindowTable({ title, w }: { title: string; w: FeeWindow }) {
  const rows: [string, number][] = [
    ["Rewards earned on this card", w.rewards_cents],
    ["Beyond your other cards", w.marginal_rewards_cents],
    ["Credits used", w.credits_cents],
    ["Awards (free nights and similar)", w.awards_cents],
    ["Annual fee", -w.fee_cents],
  ];
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>
          {formatDate(w.start)} to {formatDate(w.end)}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
          {rows.map(([label, cents]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="text-right tabular-nums">{formatUsd(cents)}</dd>
            </div>
          ))}
          <dt className="font-medium">Net, beyond your other cards</dt>
          <dd className="text-right font-medium tabular-nums">
            {signedUsd(w.net_cents, formatUsd)}
          </dd>
          <dt className="text-muted-foreground">Net, simple (all rewards)</dt>
          <dd className="text-right tabular-nums">{signedUsd(w.simple_net_cents, formatUsd)}</dd>
        </dl>
      </CardContent>
    </Card>
  );
}

export function FeeCheckView({ id }: { id: string }) {
  const query = useQuery({
    queryKey: feeKey(id),
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/cards/{user_card_id}/fee-check", {
          params: { path: { user_card_id: id } },
        }),
      ),
  });
  const data = query.data;
  return (
    <div className="flex flex-col gap-6">
      {!data ? (
        <Loading error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center gap-2">
                {data.next_fee_date
                  ? `Next fee: ${formatUsd(data.next_fee_cents)} on ${formatDate(data.next_fee_date)}`
                  : "No more fees"}
                <Badge variant={data.earns_its_fee ? "secondary" : "destructive"}>
                  {data.earns_its_fee ? "Earns its fee" : "Doesn't earn its fee"}
                </Badge>
              </CardTitle>
              <CardDescription>
                Over the last 12 months, counting only what this card added beyond your other cards,
                plus credits you marked as used.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Reasons items={data.reasons} />
            </CardContent>
          </Card>
          <div className="grid gap-4 md:grid-cols-2">
            <WindowTable title="Last 12 months (next fee)" w={data.trailing_12_months} />
            <WindowTable title="This cardmember year" w={data.cardmember_year} />
          </div>
          <Card>
            <CardHeader>
              <CardTitle>Downgrade options</CardTitle>
              <CardDescription>
                Product changes the issuer offers for this card, best first. Switch before the next
                fee posts.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {data.downgrades.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  We don&apos;t know of a product change for this card.
                </p>
              ) : (
                <ul className="flex flex-col divide-y">
                  {data.downgrades.map((d) => (
                    <li key={d.slug} className="flex flex-col gap-2 py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={`/cards/${d.slug}`} className="font-medium underline">
                          {d.name}
                        </Link>
                        <Badge variant={d.gain_cents > 0 ? "secondary" : "outline"}>
                          {signedUsd(d.gain_cents, formatUsd)} a year vs. keeping
                        </Badge>
                      </div>
                      <Reasons items={d.reasons} />
                      {d.notes ? <p className="text-xs text-muted-foreground">{d.notes}</p> : null}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
          <p className="text-xs text-muted-foreground">
            {NOT_FINANCIAL_ADVICE} {VERIFY_WITH_ISSUER}
          </p>
        </>
      )}
    </div>
  );
}

// ---- credits ----

function UsageForm({
  cardId,
  credit,
  periodStart,
  usedCents,
  label,
}: {
  cardId: string;
  credit: Credit;
  periodStart: string;
  usedCents: number;
  label: string;
}) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (used: number) =>
      unwrap(
        api.PUT("/api/v1/cards/{user_card_id}/credits/{credit_key}/usage", {
          params: { path: { user_card_id: cardId, credit_key: credit.key } },
          body: { used_cents: used, period_start: periodStart },
        }),
      ),
    onSuccess: async (data) => {
      setError(null);
      queryClient.setQueryData(creditsKey(cardId), data);
      await queryClient.invalidateQueries({ queryKey: CREDITS_KEY });
      // Unused credits feed the overview's numbers (under ["transactions", "rewards"]).
      await queryClient.invalidateQueries({ queryKey: ["transactions", "rewards"] });
      await queryClient.invalidateQueries({ queryKey: feeKey(cardId) });
    },
    onError: (e) => {
      setError(errorMessage(e));
    },
  });
  const name = `used-${credit.key}-${periodStart}`;
  const onSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cents = parseDollarsToCents(formText(new FormData(event.currentTarget), name));
    if (cents == null) {
      setError("Enter an amount like 7.50.");
      return;
    }
    if (cents > credit.amount_cents) {
      setError(`At most ${formatUsd(credit.amount_cents)}.`);
      return;
    }
    save.mutate(cents);
  };
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-2" noValidate>
      <div className="w-32">
        <Field
          name={name}
          label={label}
          inputMode="decimal"
          defaultValue={centsToInput(usedCents)}
        />
      </div>
      <Button type="submit" size="sm" variant="outline" disabled={save.isPending}>
        Save
      </Button>
      {usedCents < credit.amount_cents ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={save.isPending}
          onClick={() => {
            save.mutate(credit.amount_cents);
          }}
        >
          Used it all
        </Button>
      ) : null}
      {error ? (
        <p role="alert" className="w-full text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </form>
  );
}

function CreditCard({ cardId, credit }: { cardId: string; credit: Credit }) {
  const [showHistory, setShowHistory] = useState(false);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          {credit.name}
          {credit.locked ? <Badge variant="outline">Locked</Badge> : null}
        </CardTitle>
        <CardDescription>
          {formatUsd(credit.amount_cents)} {frequencyText(credit.frequency, credit.every_n_years)}
          {credit.reset_basis === "cardmember_year" ? ", counted from your card anniversary" : ""}.
          Resets {formatDate(credit.next_reset)}.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <div className="flex justify-between text-sm">
            <span>{formatUsd(credit.used_cents)} used</span>
            <span>{formatUsd(credit.left_cents)} left</span>
          </div>
          <Meter
            value={percentOf(credit.used_cents, credit.amount_cents)}
            label={`${credit.name} used`}
          />
        </div>
        <Reasons items={credit.reasons} />
        {credit.locked ? null : (
          <UsageForm
            cardId={cardId}
            credit={credit}
            periodStart={credit.period_start}
            usedCents={credit.used_cents}
            label="Used this period ($)"
          />
        )}
        {credit.history.length > 0 ? (
          <div>
            <Button
              size="sm"
              variant="ghost"
              aria-expanded={showHistory}
              onClick={() => {
                setShowHistory((v) => !v);
              }}
            >
              {showHistory ? "Hide past periods" : "Past periods"}
            </Button>
            {showHistory ? (
              <ul className="mt-2 flex flex-col divide-y">
                {credit.history.map((h) => (
                  <li key={h.period_start} className="flex flex-col gap-1 py-2">
                    <span className="text-sm">
                      {formatDate(h.period_start)} to {formatDate(h.period_end)}:{" "}
                      {h.locked
                        ? "locked"
                        : `${formatUsd(h.used_cents)} used, ${formatUsd(h.left_cents)} unused`}
                    </span>
                    {h.locked ? null : (
                      <UsageForm
                        cardId={cardId}
                        credit={credit}
                        periodStart={h.period_start}
                        usedCents={h.used_cents}
                        label="Used ($)"
                      />
                    )}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function CardCreditsView({ id }: { id: string }) {
  const query = useQuery({
    queryKey: creditsKey(id),
    queryFn: (): Promise<CardCredits> =>
      unwrap(
        api.GET("/api/v1/cards/{user_card_id}/credits", {
          params: { path: { user_card_id: id } },
        }),
      ),
  });
  const data = query.data;
  return (
    <div className="flex flex-col gap-6">
      {!data ? (
        <Loading error={query.error} onRetry={() => void query.refetch()} />
      ) : data.credits.length === 0 ? (
        <EmptyState icon={Ticket} title="No statement credits" headingLevel={3}>
          This card doesn&apos;t come with statement credits, so there&apos;s nothing to track here.
        </EmptyState>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {data.credits.map((c) => (
            <CreditCard key={c.key} cardId={id} credit={c} />
          ))}
        </div>
      )}
    </div>
  );
}

export function CreditsOverview() {
  const query = useQuery({
    queryKey: [...CREDITS_KEY, "overview"],
    queryFn: () => unwrap(api.GET("/api/v1/credits")),
  });
  const data = query.data;
  if (!data) return <Loading error={query.error} onRetry={() => void query.refetch()} />;
  if (data.items.length === 0) {
    return (
      <EmptyState icon={Ticket} title="No credits to track" headingLevel={3}>
        Statement credits (like a monthly dining or travel credit) show up here once you add a card
        that has them. Mark what you use so nothing resets unused.
      </EmptyState>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {data.left_soon_cents > 0 ? (
        <InlineNotice tone="warn" title="Use it or lose it">
          {formatUsd(data.left_soon_cents)} in credits resets in the next two weeks.
        </InlineNotice>
      ) : null}
      <ul className="flex flex-col divide-y rounded-xl bg-card shadow-xs ring-1 ring-foreground/8">
        {data.items.map((i) => (
          <li key={`${i.card.id}-${i.key}`}>
            <Link
              href={`/wallet/${i.card.id}?tab=credits`}
              className="flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-ring"
            >
              <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <span className="flex min-w-0 flex-col">
                  <span className="font-medium">{i.name}</span>
                  <span className="text-sm text-muted-foreground">
                    {i.card.nickname ?? i.card.name}
                  </span>
                </span>
                <span className="flex flex-wrap items-center gap-2 text-sm">
                  {i.locked ? (
                    <Badge variant="outline">Locked</Badge>
                  ) : (
                    <span className="tabular-nums">
                      {formatUsd(i.left_cents)} of {formatUsd(i.amount_cents)} left
                    </span>
                  )}
                  <Badge variant={i.resets_soon ? "destructive" : "secondary"}>
                    Resets {daysText(i.days_until_reset)} ({formatDate(i.next_reset)})
                  </Badge>
                </span>
              </span>
              <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">
        Soonest reset first. Credits left unused when a period ends count as missed value.
      </p>
    </div>
  );
}

// ---- sign-up bonus ----

function optionalCents(form: FormData, name: string): number | null | "bad" {
  const text = formText(form, name).trim();
  if (!text) return null;
  return parseDollarsToCents(text) ?? "bad";
}

function BonusForm({ id, data, onDone }: { id: string; data: Bonus; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const offer = data.offer;
  const mine = offer?.source === "yours" ? offer : null;
  const save = useMutation({
    mutationFn: (body: BonusIn) =>
      unwrap(
        api.PUT("/api/v1/cards/{user_card_id}/signup-bonus", {
          params: { path: { user_card_id: id } },
          body,
        }),
      ),
    onSuccess: (result) => {
      queryClient.setQueryData(bonusKey(id), result);
      onDone();
    },
    onError: (e) => {
      setError(errorMessage(e));
    },
  });
  const onSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const minSpend = optionalCents(form, "min_spend");
    const cash = optionalCents(form, "reward_cash");
    const pointsText = formText(form, "reward_points").replaceAll(",", "").trim();
    const points = pointsText ? Number(pointsText) : null;
    if (minSpend === "bad" || cash === "bad") {
      setError("Enter amounts like 4000 or 4,000.00.");
      return;
    }
    if (points !== null && (!Number.isSafeInteger(points) || points <= 0)) {
      setError("Enter the points as a whole number.");
      return;
    }
    if (points !== null && cash !== null) {
      setError("Enter the bonus in points or in dollars, not both.");
      return;
    }
    const deadline = formText(form, "deadline_on");
    save.mutate({
      min_spend_cents: minSpend,
      reward_points: points,
      reward_cents: cash,
      started_on: formText(form, "started_on") || null,
      deadline_on: deadline || null,
      received_on: data.received_on,
    });
  };
  return (
    <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2" noValidate>
      <p className="text-sm text-muted-foreground sm:col-span-2">
        Got a targeted offer? Enter its terms. Leave a field blank to use the public offer
        {data.catalog_offer ? "" : " (we don't have one for this card, so fill them all in)"}.
      </p>
      <Field
        name="min_spend"
        label="Minimum spend ($)"
        inputMode="decimal"
        defaultValue={mine ? centsToInput(mine.min_spend_cents) : ""}
      />
      <Field
        name="reward_points"
        label="Bonus points"
        inputMode="numeric"
        defaultValue={mine?.reward_points ? String(mine.reward_points) : ""}
      />
      <Field
        name="reward_cash"
        label="Or a cash bonus ($)"
        inputMode="decimal"
        defaultValue={mine?.reward_cents ? centsToInput(mine.reward_cents) : ""}
      />
      <Field
        name="started_on"
        label="Start (defaults to the open date)"
        type="date"
        defaultValue={mine ? mine.started_on : ""}
      />
      <Field
        name="deadline_on"
        label="Last day to reach the minimum"
        type="date"
        defaultValue={mine ? mine.deadline_on : ""}
      />
      {error ? (
        <p role="alert" className="text-sm text-destructive sm:col-span-2">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" disabled={save.isPending}>
          {data.tracked ? "Save" : "Start tracking"}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function BonusProgress({ data }: { data: Bonus }) {
  const p = data.progress;
  const offer = data.offer;
  if (!p || !offer) return null;
  const hasFixed = offer.reward_points != null || offer.reward_cents != null;
  const reward =
    offer.reward_points != null
      ? `${offer.reward_points.toLocaleString("en-US")} ${offer.program ?? "points"}`
      : formatUsd(offer.reward_cents ?? 0);
  const match = offer.match_multiplier != null && p.match_ends_on != null;
  const matchHow =
    offer.match_multiplier === "1" ? "dollar for dollar" : `at ${offer.match_multiplier ?? ""}x`;
  const status = data.received_on ? "Received" : BONUS_STATUS_LABEL[p.status];
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          {hasFixed
            ? `${reward}${match ? " + rewards match" : ""} (worth about ${formatUsd(p.value_cents)})`
            : `Rewards match: ${formatUsd(p.match_cents)} so far`}
          {hasFixed ? (
            <Badge
              variant={
                p.status === "at_risk" || p.status === "missed" ? "destructive" : "secondary"
              }
            >
              {status}
            </Badge>
          ) : null}
          {offer.source === "yours" ? <Badge variant="outline">Your offer</Badge> : null}
        </CardTitle>
        <CardDescription>
          {hasFixed
            ? `Spend ${formatUsd(offer.min_spend_cents)} from ${formatDate(offer.started_on)} through ${formatDate(offer.deadline_on)}.`
            : ""}
          {match
            ? `${hasFixed ? " " : ""}Everything you earn on this card through ${formatDate(p.match_ends_on ?? "")} is matched ${matchHow}, paid after that.`
            : ""}
          {data.received_on ? ` Received on ${formatDate(data.received_on)}.` : ""}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {hasFixed ? (
          <>
            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-sm">
                <span>{formatUsd(p.progress_cents)} spent</span>
                <span>{formatUsd(p.remaining_cents)} to go</span>
              </div>
              <Meter
                value={percentOf(p.progress_cents, offer.min_spend_cents)}
                label="Minimum spend progress"
              />
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
              <dt className="text-muted-foreground">Days left</dt>
              <dd>{p.days_left}</dd>
              <dt className="text-muted-foreground">Needed</dt>
              <dd>
                {formatUsd(p.required_monthly_cents)} a month ({formatUsd(p.required_daily_cents)} a
                day)
              </dd>
              <dt className="text-muted-foreground">Your usual pace</dt>
              <dd>{formatUsd(p.average_monthly_cents)} a month across your cards</dd>
              <dt className="text-muted-foreground">Projected by the deadline</dt>
              <dd>{formatUsd(p.projected_cents)}</dd>
            </dl>
          </>
        ) : null}
        {match ? (
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Rewards earned so far</dt>
            <dd>{formatUsd(p.match_earned_cents)}</dd>
            <dt className="text-muted-foreground">Match so far</dt>
            <dd>{formatUsd(p.match_cents)}</dd>
            <dt className="text-muted-foreground">Match period ends</dt>
            <dd>{formatDate(p.match_ends_on ?? "")}</dd>
          </dl>
        ) : null}
        <Reasons items={p.reasons} />
      </CardContent>
    </Card>
  );
}

export function BonusTrackerView({ id }: { id: string }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const query = useQuery({
    queryKey: bonusKey(id),
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/cards/{user_card_id}/signup-bonus", {
          params: { path: { user_card_id: id } },
        }),
      ),
  });
  const received = useMutation({
    mutationFn: (data: Bonus) =>
      unwrap(
        api.PUT("/api/v1/cards/{user_card_id}/signup-bonus", {
          params: { path: { user_card_id: id } },
          body: {
            ...(data.offer?.source === "yours"
              ? {
                  min_spend_cents: data.offer.min_spend_cents,
                  reward_points: data.offer.reward_points,
                  reward_cents: data.offer.reward_cents,
                  started_on: data.offer.started_on,
                  deadline_on: data.offer.deadline_on,
                }
              : {}),
            received_on: data.received_on ? null : data.as_of,
          },
        }),
      ),
    onSuccess: (result) => {
      queryClient.setQueryData(bonusKey(id), result);
    },
  });
  const stop = useMutation({
    mutationFn: () =>
      unwrap(
        api.DELETE("/api/v1/cards/{user_card_id}/signup-bonus", {
          params: { path: { user_card_id: id } },
        }),
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: bonusKey(id) });
    },
  });
  const data = query.data;
  return (
    <div className="flex flex-col gap-6">
      <p className="text-muted-foreground">
        Net purchases on this card count toward the minimum; refunds take them back.
      </p>
      {!data ? (
        <Loading error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <>
          {data.offer ? (
            <BonusProgress data={data} />
          ) : (
            <p className="text-muted-foreground">
              We don&apos;t have a sign-up offer on record for this card. Enter yours to track it.
            </p>
          )}
          {editing ? (
            <Card>
              <CardContent className="pt-6">
                <BonusForm
                  id={id}
                  data={data}
                  onDone={() => {
                    setEditing(false);
                  }}
                />
              </CardContent>
            </Card>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  setEditing(true);
                }}
              >
                {data.tracked ? "Edit offer" : "Track with my offer"}
              </Button>
              {data.offer ? (
                <Button
                  variant="outline"
                  disabled={received.isPending}
                  onClick={() => {
                    received.mutate(data);
                  }}
                >
                  {data.received_on ? "Not received yet" : "Mark bonus received"}
                </Button>
              ) : null}
              {data.tracked ? (
                <Button
                  variant="ghost"
                  disabled={stop.isPending}
                  onClick={() => {
                    stop.mutate();
                  }}
                >
                  Stop tracking
                </Button>
              ) : null}
            </div>
          )}
          {received.error || stop.error ? (
            <p role="alert" className="text-sm text-destructive">
              {errorMessage(received.error ?? stop.error)}
            </p>
          ) : null}
          <p className="text-xs text-muted-foreground">
            {NOT_FINANCIAL_ADVICE} {VERIFY_WITH_ISSUER}
          </p>
        </>
      )}
    </div>
  );
}
