"use client";

import { unwrap, type components } from "@rp/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useId, useState, type ReactNode, type SyntheticEvent } from "react";

import { Field } from "@/components/auth-forms";
import { useCatalogCards } from "@/components/card-picker";
import { BasisNote } from "@/components/compare-parts";
import { GenericCard } from "@/components/generic-card";
import { LastVerifiedBadge } from "@/components/last-verified-badge";
import { MemberPicker, useHouseholdMembers } from "@/components/member-picker";
import { SELECT_CLASS } from "@/components/spending-controls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { InlineNotice } from "@/components/ui/inline-notice";
import { Label } from "@/components/ui/label";
import { Section, SectionStack } from "@/components/ui/section";
import { ErrorBlock, LoadingBlock } from "@/components/ui/status-blocks";
import { api } from "@/lib/api";
import { errorMessage, formText } from "@/lib/auth";
import { formatDate, formatUsd, todayIso } from "@rp/shared/format";
import { compareHref } from "@rp/shared/next-card";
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
} from "@rp/shared/planner";
import { cn } from "@/lib/utils";

type Application = components["schemas"]["ApplicationOut"];

const MONTH_STYLE: Record<PlanMonth["status"], string> = {
  pick: "bg-primary-soft ring-primary/30",
  no_pick: "bg-card ring-foreground/8",
  spacing: "bg-muted/60 ring-foreground/5",
  yearly_limit: "bg-muted/60 ring-foreground/5",
  loan_pause: "bg-warning-soft ring-warning/25",
};

/** A section that starts closed (settings and history the plan reads). */
function Disclosure({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <section className="rounded-xl bg-card text-card-foreground shadow-xs ring-1 ring-foreground/8">
      <h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          className="flex min-h-11 w-full items-center gap-3 rounded-xl p-5 text-left focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          onClick={() => {
            setOpen(!open);
          }}
        >
          <span className="min-w-0 flex-1">
            <span className="block text-lg font-semibold">{title}</span>
            <span className="block text-sm text-muted-foreground">{description}</span>
          </span>
          <ChevronDown
            aria-hidden="true"
            className={cn("size-5 shrink-0 transition-transform", open && "rotate-180")}
          />
        </button>
      </h2>
      <div id={id} hidden={!open} className="px-5 pb-5">
        {children}
      </div>
    </section>
  );
}

function memberParam(memberId: string): { member_id?: string } {
  return memberId ? { member_id: memberId } : {};
}

function Timeline({ plan }: { plan: Plan }) {
  return (
    <Section
      title="Timeline"
      description="When to apply, month by month, with the gaps issuer rules and your plans need."
    >
      <ol className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
        {plan.months.map((m) => (
          <li
            key={m.month}
            className={cn(
              "flex min-h-20 flex-col gap-1 rounded-lg p-2.5 text-xs ring-1",
              MONTH_STYLE[m.status],
            )}
          >
            <span className="font-medium">{monthLabel(m.month)}</span>
            <span className={m.status === "pick" ? "text-primary" : "text-muted-foreground"}>
              {MONTH_STATUS_LABEL[m.status]}
            </span>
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
    </Section>
  );
}

function Picks({ plan }: { plan: Plan }) {
  const list = picks(plan);
  const catalog = useCatalogCards();
  const network = new Map((catalog.data?.cards ?? []).map((c) => [c.slug, c.network]));
  return (
    <Section title="Recommended cards" description="Best first-year value for how you spend.">
      {list.length === 0 ? (
        <EmptyState headingLevel={3} title="No card fits this plan yet">
          See &ldquo;Why not now&rdquo; below for what&apos;s holding each card back.
        </EmptyState>
      ) : (
        <ol className="flex flex-col gap-4">
          {list.map(({ month, pick }, i) => (
            <li
              key={pick.card.slug}
              className={cn(
                "flex flex-col gap-5 rounded-xl bg-card p-5 shadow-xs ring-1 sm:flex-row",
                i === 0 ? "ring-primary/30" : "ring-foreground/8",
              )}
            >
              <div className="w-full max-w-52 shrink-0">
                <GenericCard
                  name={pick.card.name}
                  issuer={pick.card.issuer}
                  network={network.get(pick.card.slug) ?? ""}
                  color={pick.card.color}
                  annualFeeCents={pick.card.annual_fee_cents}
                  size="sm"
                  className="max-w-none"
                />
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {i === 0 ? <Badge>Top pick</Badge> : null}
                  <Badge variant="secondary">
                    {monthLabel(month, "long")} · from {formatDate(pick.apply_on)}
                  </Badge>
                  <LastVerifiedBadge date={pick.card.last_verified_on} />
                </div>
                <h3 className="text-lg font-semibold">{pick.card.name}</h3>
                <p className="text-sm">
                  First-year value about{" "}
                  <strong className="tabular-nums">{formatUsd(pick.value_cents)}</strong>
                </p>
                <ul className="flex list-disc flex-col gap-0.5 pl-5 text-sm">
                  {pick.why.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
                {pick.cautions.length > 0 ? (
                  <ul className="flex list-disc flex-col gap-0.5 pl-5 text-sm text-muted-foreground">
                    {pick.cautions.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                ) : null}
                <div className="mt-1 flex flex-wrap gap-2">
                  <Button
                    asChild
                    variant={i === 0 ? "default" : "outline"}
                    className="pointer-coarse:h-11"
                  >
                    <Link href={compareHref(pick.card.slug)}>Compare with my cards</Link>
                  </Button>
                  <Button asChild variant="ghost" className="pointer-coarse:h-11">
                    <Link href={`/cards/${pick.card.slug}`}>Card details</Link>
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}

const NOT_NOW_LIMIT = 4;

function WhyNotNow({ plan }: { plan: Plan }) {
  const [all, setAll] = useState(false);
  const list = notNow(plan);
  const shown = all ? list : list.slice(0, NOT_NOW_LIMIT);
  if (list.length === 0) return null;
  return (
    <Section
      title="Why not now"
      description="Other cards, and what's holding each one back right now."
    >
      <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {shown.map((c) => (
          <li
            key={c.card.slug}
            className="flex flex-col gap-2 rounded-xl bg-card p-4 text-sm shadow-xs ring-1 ring-foreground/8"
          >
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={`/cards/${c.card.slug}`}
                className="font-medium underline-offset-4 hover:underline"
              >
                {c.card.name}
              </Link>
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
      {list.length > NOT_NOW_LIMIT ? (
        <div>
          <Button
            variant="outline"
            className="pointer-coarse:h-11"
            aria-expanded={all}
            onClick={() => {
              setAll(!all);
            }}
          >
            {all ? "Show fewer" : `Show all ${list.length}`}
          </Button>
        </div>
      ) : null}
    </Section>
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
    <Disclosure
      title="Your planning settings"
      description="Score range, a loan coming up, and how often you open cards."
    >
      <p className="mb-4 text-sm text-muted-foreground">
        A score range is enough; we never ask for your exact score. A big loan coming up pauses new
        cards before it (&ldquo;Before your mortgage&rdquo;).
      </p>
      <form onSubmit={onSubmit} className="grid grid-cols-1 gap-4 sm:grid-cols-2" noValidate>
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
    </Disclosure>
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
  const count = apps.data?.applications.length ?? 0;
  return (
    <Disclosure
      title="Applications"
      description={
        count > 0
          ? `${count} recent ${count === 1 ? "application" : "applications"}. Issuer rules count them.`
          : "Recent applications and bonuses. Issuer rules (like 5/24) count them."
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">
          Cards in your wallet already count by their open date.
        </p>
        {apps.isPending ? (
          <LoadingBlock rows={1} label="Loading applications" />
        ) : (apps.data?.applications ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">No applications yet.</p>
        ) : (
          <ul className="flex flex-col gap-2 text-sm">
            {apps.data?.applications.map((a) => (
              <li
                key={a.id}
                className="flex flex-wrap items-center gap-2 rounded-lg p-2 ring-1 ring-foreground/8"
              >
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
                  className="ml-auto pointer-coarse:h-11"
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
        <form onSubmit={onSubmit} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
      </div>
    </Disclosure>
  );
}

/** The Recommended tab: which card to get and when, with the settings the plan uses. */
export function PlannerPanel() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const memberId = params.get("member") ?? "";
  const household = (useHouseholdMembers().data?.members.length ?? 0) > 1;
  const [months, setMonths] = useState<12 | 24>(12);
  const plan = useQuery({
    queryKey: [...PLANNER_KEY, "plan", memberId, months],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/planner", { params: { query: { ...memberParam(memberId), months } } }),
      ),
  });
  const setMember = (id: string) => {
    const next = new URLSearchParams(params.toString());
    if (id) next.set("member", id);
    else next.delete("member");
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  return (
    <SectionStack>
      <div className="flex flex-wrap items-end gap-4">
        {household ? (
          <div className="w-full sm:w-56">
            <MemberPicker
              id="planner-member"
              label="Plan for"
              value={memberId}
              onChange={setMember}
            />
          </div>
        ) : null}
        <fieldset className="flex items-center gap-1 rounded-lg bg-muted p-1">
          <legend className="sr-only">Months to plan</legend>
          {([12, 24] as const).map((n) => (
            <Button
              key={n}
              size="sm"
              variant={months === n ? "outline" : "ghost"}
              aria-pressed={months === n}
              className={cn("pointer-coarse:h-10", months === n && "shadow-xs")}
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
        <LoadingBlock variant="panel" label="Planning" />
      ) : plan.isError ? (
        <ErrorBlock onRetry={() => void plan.refetch()} retrying={plan.isFetching}>
          {errorMessage(plan.error)}
        </ErrorBlock>
      ) : (
        <>
          <div className="-mt-4 flex flex-col gap-3">
            <div className="flex flex-wrap gap-2 text-sm">
              <Badge variant="secondary">{newCardsText(plan.data.new_cards_24)}</Badge>
              <Badge variant="secondary">
                Spending about {formatUsd(plan.data.yearly_spend_cents)} a year
              </Badge>
              {plan.data.pause_starts_on && plan.data.pause_ends_on ? (
                <Badge variant="outline">
                  Loan pause {formatDate(plan.data.pause_starts_on)} –{" "}
                  {formatDate(plan.data.pause_ends_on)}
                </Badge>
              ) : null}
            </div>
            <BasisNote basis={plan.data.spending_basis} />
            {plan.data.notes.map((n) => (
              <InlineNotice
                key={n}
                action={
                  plan.data.yearly_spend_cents === 0 ? (
                    <Button asChild size="sm" variant="outline">
                      <Link href="/spending">Add spending</Link>
                    </Button>
                  ) : undefined
                }
              >
                {n}
              </InlineNotice>
            ))}
          </div>
          <Picks plan={plan.data} />
          <Timeline plan={plan.data} />
          <WhyNotNow plan={plan.data} />
          <div className="flex flex-col gap-4">
            {/* Remounts (fresh form values) when the member or the saved profile changes. */}
            <ProfileForm
              key={JSON.stringify(plan.data.profile)}
              memberId={memberId}
              profile={plan.data.profile}
            />
            <Applications memberId={memberId} />
          </div>
          <p className="text-xs text-muted-foreground">{plan.data.disclaimers.join(" ")}</p>
        </>
      )}
    </SectionStack>
  );
}
