"use client";

import { unwrap, type components } from "@rp/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type SyntheticEvent } from "react";

import { Field } from "@/components/auth-forms";
import { LastVerifiedBadge } from "@/components/last-verified-badge";
import { MemberPicker } from "@/components/member-picker";
import { SELECT_CLASS } from "@/components/spending-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { errorMessage, formText } from "@/lib/auth";
import { formatDate, formatUsd, todayIso } from "@/lib/format";
import {
  LOAN_TYPES,
  MONTH_STATUS_LABEL,
  PLANNER_KEY,
  RULE_STATUS_LABEL,
  SCORE_RANGES,
  draftFromProfile,
  monthLabel,
  newCardsText,
  notNow,
  picks,
  profileBody,
  type Plan,
  type PlanMonth,
  type PlannerProfile,
  type ProfileDraft,
} from "@/lib/planner";

type Application = components["schemas"]["ApplicationOut"];

const MONTH_STYLE: Record<PlanMonth["status"], string> = {
  pick: "border-primary bg-primary/10",
  no_pick: "border-border",
  spacing: "border-dashed border-border bg-muted/50",
  yearly_limit: "border-dashed border-border bg-muted/50",
  loan_pause: "border-warning bg-warning/10",
};

function memberParam(memberId: string): { member_id?: string } {
  return memberId ? { member_id: memberId } : {};
}

function Timeline({ plan }: { plan: Plan }) {
  return (
    <section aria-labelledby="timeline-title" className="flex flex-col gap-3">
      <h2 id="timeline-title" className="text-lg font-semibold">
        Timeline
      </h2>
      <ol className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
        {plan.months.map((m) => (
          <li
            key={m.month}
            className={`flex min-h-20 flex-col gap-1 rounded-lg border p-2 text-xs ${MONTH_STYLE[m.status]}`}
          >
            <span className="font-medium">{monthLabel(m.month)}</span>
            <span className="text-muted-foreground">{MONTH_STATUS_LABEL[m.status]}</span>
            {m.pick ? (
              <span className="font-semibold">
                {m.pick.card.name}
                <span className="block font-normal text-muted-foreground">
                  from {formatDate(m.pick.apply_on)}
                </span>
              </span>
            ) : null}
          </li>
        ))}
      </ol>
    </section>
  );
}

function Picks({ plan }: { plan: Plan }) {
  const list = picks(plan);
  return (
    <section aria-labelledby="picks-title" className="flex flex-col gap-3">
      <h2 id="picks-title" className="text-lg font-semibold">
        Recommended cards
      </h2>
      {list.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No card fits this plan yet. See &ldquo;Why not now&rdquo; below.
        </p>
      ) : (
        <ol className="flex flex-col gap-3">
          {list.map(({ month, pick }) => (
            <li key={pick.card.slug} className="rounded-xl border p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  aria-hidden
                  className="inline-block size-4 rounded"
                  style={{ background: pick.card.color }}
                />
                <h3 className="font-semibold">{pick.card.name}</h3>
                <span className="text-sm text-muted-foreground">{pick.card.issuer}</span>
                <Badge variant="secondary">
                  {monthLabel(month, "long")} · from {formatDate(pick.apply_on)}
                </Badge>
                <LastVerifiedBadge date={pick.card.last_verified_on} />
              </div>
              <p className="mt-2 text-sm">
                First-year value about <strong>{formatUsd(pick.value_cents)}</strong>
              </p>
              <h4 className="mt-2 text-sm font-medium">Why</h4>
              <ul className="list-disc pl-5 text-sm">
                {pick.why.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              {pick.cautions.length > 0 ? (
                <>
                  <h4 className="mt-2 text-sm font-medium">Good to know</h4>
                  <ul className="list-disc pl-5 text-sm text-muted-foreground">
                    {pick.cautions.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </>
              ) : null}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function WhyNotNow({ plan }: { plan: Plan }) {
  const [all, setAll] = useState(false);
  const list = notNow(plan);
  const shown = all ? list : list.slice(0, 8);
  return (
    <section aria-labelledby="notnow-title" className="flex flex-col gap-3">
      <h2 id="notnow-title" className="text-lg font-semibold">
        Why not now
      </h2>
      <ul className="grid gap-3 md:grid-cols-2">
        {shown.map((c) => (
          <li key={c.card.slug} className="flex flex-col gap-2 rounded-xl border p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{c.card.name}</span>
              <Badge variant={c.status === "allowed" ? "secondary" : "outline"}>
                {RULE_STATUS_LABEL[c.status]}
              </Badge>
              {c.planned_on ? (
                <Badge variant="secondary">Planned {formatDate(c.planned_on)}</Badge>
              ) : null}
            </div>
            <ul className="list-disc pl-5">
              {c.why_not_now.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            {c.cautions.length > 0 ? (
              <ul className="list-disc pl-5 text-muted-foreground">
                {c.cautions.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            ) : null}
          </li>
        ))}
      </ul>
      {list.length > shown.length || all ? (
        <div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setAll(!all);
            }}
          >
            {all ? "Show fewer" : `Show all ${list.length}`}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

function ProfileForm({ memberId, profile }: { memberId: string; profile: PlannerProfile }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<ProfileDraft>(draftFromProfile(profile));
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (body: components["schemas"]["PlannerProfileIn"]) =>
      unwrap(
        api.PUT("/api/v1/planner/profile", { params: { query: memberParam(memberId) }, body }),
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: PLANNER_KEY });
    },
  });
  const set = (key: keyof ProfileDraft) => (value: string) => {
    setDraft({ ...draft, [key]: value });
  };
  const onSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const result = profileBody(draft);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    save.mutate(result.body);
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 className="text-base font-semibold">Your planning settings</h2>
        </CardTitle>
        <CardDescription>
          A score range is enough; we never ask for your exact score. A big loan coming up pauses
          new cards before it (&ldquo;Before your mortgage&rdquo;).
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2" noValidate>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="profile-score">Credit score range</Label>
            <select
              id="profile-score"
              className={SELECT_CLASS}
              value={draft.scoreRange}
              onChange={(e) => {
                set("scoreRange")(e.target.value);
              }}
            >
              {SCORE_RANGES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="profile-loan">Upcoming loan</Label>
            <select
              id="profile-loan"
              className={SELECT_CLASS}
              value={draft.loanType}
              onChange={(e) => {
                set("loanType")(e.target.value);
              }}
            >
              <option value="">None</option>
              {LOAN_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
          <Field
            name="loan_date"
            label="Loan date"
            type="date"
            value={draft.loanDate}
            onChange={(e) => {
              set("loanDate")(e.target.value);
            }}
          />
          <Field
            name="pause_months"
            label="Pause before the loan (months)"
            inputMode="numeric"
            value={draft.pauseMonths}
            onChange={(e) => {
              set("pauseMonths")(e.target.value);
            }}
          />
          <Field
            name="max_per_year"
            label="At most new cards a year"
            inputMode="numeric"
            value={draft.maxPerYear}
            onChange={(e) => {
              set("maxPerYear")(e.target.value);
            }}
          />
          <Field
            name="spacing_days"
            label="Days between applications"
            inputMode="numeric"
            value={draft.spacingDays}
            onChange={(e) => {
              set("spacingDays")(e.target.value);
            }}
          />
          <div className="flex flex-col gap-2 sm:col-span-2">
            {(error ?? (save.isError ? errorMessage(save.error) : null)) ? (
              <p role="alert" className="text-sm text-destructive">
                {error ?? errorMessage(save.error)}
              </p>
            ) : null}
            <div>
              <Button type="submit" disabled={save.isPending}>
                {save.isPending ? "Saving…" : "Save and replan"}
              </Button>
            </div>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function Applications({ memberId }: { memberId: string }) {
  const queryClient = useQueryClient();
  const key = [...PLANNER_KEY, "applications", memberId] as const;
  const apps = useQuery({
    queryKey: key,
    queryFn: () =>
      unwrap(api.GET("/api/v1/planner/applications", { params: { query: memberParam(memberId) } })),
  });
  const catalog = useQuery({
    queryKey: ["catalog", "cards", {}],
    queryFn: () => unwrap(api.GET("/api/v1/catalog/cards")),
  });
  const [cardSlug, setCardSlug] = useState("");
  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: PLANNER_KEY });
  };
  const add = useMutation({
    mutationFn: (body: components["schemas"]["ApplicationIn"]) =>
      unwrap(api.POST("/api/v1/planner/applications", { body })),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: (id: string) =>
      unwrap(
        api.DELETE("/api/v1/planner/applications/{application_id}", {
          params: { path: { application_id: id } },
        }),
      ),
    onSuccess: invalidate,
  });
  const onSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formEl = event.currentTarget;
    const form = new FormData(formEl);
    const result = formText(form, "result") as Application["result"];
    add.mutate(
      {
        member_id: memberId || null,
        card_slug: cardSlug || null,
        card_text: cardSlug ? null : formText(form, "card_text") || null,
        applied_on: formText(form, "applied_on"),
        result,
        bonus_received_on: formText(form, "bonus_received_on") || null,
      },
      {
        onSuccess: () => {
          formEl.reset();
          setCardSlug("");
        },
      },
    );
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 className="text-base font-semibold">Applications</h2>
        </CardTitle>
        <CardDescription>
          Recent applications and when each bonus was paid. Issuer rules (like 5/24 and bonus
          waiting periods) count them. Cards in your wallet already count by their open date.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {apps.isPending ? (
          <Skeleton className="h-16 w-full" />
        ) : (apps.data?.applications ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">No applications yet.</p>
        ) : (
          <ul className="flex flex-col gap-2 text-sm">
            {apps.data?.applications.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-2 rounded-lg border p-2">
                <span className="font-medium">{a.card?.name ?? a.card_text}</span>
                <span className="text-muted-foreground">applied {formatDate(a.applied_on)}</span>
                <Badge variant="outline">{a.result}</Badge>
                {a.bonus_received_on ? (
                  <span className="text-muted-foreground">
                    bonus {formatDate(a.bonus_received_on)}
                  </span>
                ) : null}
                <Button
                  size="sm"
                  variant="ghost"
                  className="ml-auto"
                  disabled={remove.isPending}
                  onClick={() => {
                    remove.mutate(a.id);
                  }}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="app-card">Card</Label>
            <select
              id="app-card"
              className={SELECT_CLASS}
              value={cardSlug}
              onChange={(e) => {
                setCardSlug(e.target.value);
              }}
            >
              <option value="">Not in the list (type it below)</option>
              {(catalog.data?.cards ?? []).map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.name} · {c.issuer}
                </option>
              ))}
            </select>
          </div>
          {cardSlug ? null : (
            <Field name="card_text" label="Card name" maxLength={200} hint="No card numbers." />
          )}
          <Field name="applied_on" label="Applied on" type="date" required max={todayIso()} />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="app-result">Result</Label>
            <select id="app-result" name="result" className={SELECT_CLASS} defaultValue="approved">
              <option value="approved">Approved</option>
              <option value="pending">Pending</option>
              <option value="denied">Denied</option>
            </select>
          </div>
          <Field
            name="bonus_received_on"
            label="Bonus paid on (optional)"
            type="date"
            max={todayIso()}
          />
          <div className="flex flex-col gap-2 sm:col-span-2">
            {add.isError ? (
              <p role="alert" className="text-sm text-destructive">
                {errorMessage(add.error)}
              </p>
            ) : null}
            <div>
              <Button type="submit" disabled={add.isPending}>
                Add application
              </Button>
            </div>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

export function PlannerPanel() {
  const router = useRouter();
  const params = useSearchParams();
  const memberId = params.get("member") ?? "";
  const [months, setMonths] = useState<12 | 24>(12);
  const plan = useQuery({
    queryKey: [...PLANNER_KEY, "plan", memberId, months],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/planner", { params: { query: { ...memberParam(memberId), months } } }),
      ),
  });
  const setMember = (id: string) => {
    router.replace(id ? `/planner?member=${id}` : "/planner");
  };
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-end gap-4">
        <div className="w-56">
          <MemberPicker
            id="planner-member"
            label="Plan for"
            value={memberId}
            onChange={setMember}
          />
        </div>
        <fieldset className="flex items-center gap-2">
          <legend className="sr-only">Months to plan</legend>
          {([12, 24] as const).map((n) => (
            <Button
              key={n}
              size="sm"
              variant={months === n ? "default" : "outline"}
              aria-pressed={months === n}
              onClick={() => {
                setMonths(n);
              }}
            >
              {n} months
            </Button>
          ))}
        </fieldset>
      </div>
      {plan.isPending ? (
        <Skeleton className="h-96 w-full" />
      ) : plan.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(plan.error)}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2 text-sm">
            <Badge variant="secondary">{newCardsText(plan.data.new_cards_24)}</Badge>
            <Badge variant="outline">
              Spending about {formatUsd(plan.data.yearly_spend_cents)} a year
            </Badge>
            {plan.data.pause_starts_on && plan.data.pause_ends_on ? (
              <Badge variant="outline">
                Loan pause {formatDate(plan.data.pause_starts_on)} –{" "}
                {formatDate(plan.data.pause_ends_on)}
              </Badge>
            ) : null}
          </div>
          {plan.data.notes.map((n) => (
            <p key={n} className="text-sm text-muted-foreground">
              {n}
            </p>
          ))}
          <Timeline plan={plan.data} />
          <Picks plan={plan.data} />
          <WhyNotNow plan={plan.data} />
          {/* Remounts (fresh form values) when the member or the saved profile changes. */}
          <ProfileForm
            key={JSON.stringify(plan.data.profile)}
            memberId={memberId}
            profile={plan.data.profile}
          />
          <Applications memberId={memberId} />
          <div className="flex flex-col gap-1 text-xs text-muted-foreground">
            {plan.data.disclaimers.map((d) => (
              <p key={d}>{d}</p>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
