"use client";

import { ArrowDownRight, ArrowUpRight, Equal } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useId, useState, type ReactNode } from "react";
import { Bar, BarChart, LabelList, ReferenceLine, XAxis, YAxis } from "recharts";

import { GenericCard } from "@/components/generic-card";
import { LastVerifiedBadge } from "@/components/last-verified-badge";
import {
  DEFAULT_SPENDING,
  SpendingControls,
  spendingInput,
  type SpendingState,
} from "@/components/spending-controls";
import { Button } from "@/components/ui/button";
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart";
import { InlineNotice } from "@/components/ui/inline-notice";
import { Section } from "@/components/ui/section";
import {
  VERDICT_LABEL,
  basisText,
  cpd,
  gainBars,
  hasSpendingGains,
  signedCpd,
  type CategoryRate,
  type FitResult,
  type GainMode,
  type SpendingBasis,
  type Verdict,
} from "@rp/shared/compare";
import {
  RATE_FILTER_LABEL,
  canUseOnlyLogged,
  earnsMoreLines,
  filterRates,
  fitVerdict,
  rateNotes,
  rateOverlapText,
  spendingOverlapText,
  spendingWinPct,
  typicalSourceText,
  type RateFilter,
} from "@rp/shared/compare-view";
import { feeText } from "@rp/shared/card-format";
import { formatUsd } from "@rp/shared/format";
import { signedUsd } from "@rp/shared/recommendations";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { cn } from "@/lib/utils";

/*
 * Pieces of the Compare pages (one card with yours, two cards head to head) and the
 * card detail's compare summary. Rates come from POST /recommendations/fit.
 */

export type Basis = "auto" | "logged";

/** Spending state for the Compare pages, with the "Use only my spending" choice. */
export function useCompareSpending() {
  const [spending, setSpending] = useState<SpendingState>(DEFAULT_SPENDING);
  const settled = useDebouncedValue(spending, 400);
  const basis: Basis = spending.basis ?? "auto";
  return {
    spending,
    setSpending,
    input: spendingInput(settled),
    basis,
    setBasis: (next: Basis) => {
      setSpending({ ...spending, basis: next });
    },
  };
}

/** Change the Compare tab's query (`card`, `vs`), keeping the tab. */
export function useCompareQuery() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  return (patch: Record<string, string | null>) => {
    const query = new URLSearchParams(params.toString());
    query.set("tab", "compare");
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) query.delete(key);
      else query.set(key, value);
    }
    router.replace(`${pathname}?${query.toString()}`, { scroll: false });
  };
}

/** The spending controls under a compare, titled so they're easy to find. */
export function CompareSpending({
  spending,
  setSpending,
  input,
}: {
  spending: SpendingState;
  setSpending: (next: SpendingState) => void;
  input: ReturnType<typeof spendingInput>;
}) {
  return (
    <Section
      title="Spending used"
      description="Switch to a yearly budget, set how much of the credits you'd use, or pick a household member."
    >
      <SpendingControls value={spending} onChange={setSpending} />
      {"error" in input && spending.source === "profile" ? (
        <InlineNotice>{input.error}</InlineNotice>
      ) : null}
    </Section>
  );
}

/** A small one-of-several toggle (buttons with aria-pressed, like the planner's). */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: ReactNode }[];
  onChange: (next: T) => void;
  className?: string;
}) {
  return (
    <fieldset
      className={cn("flex flex-wrap items-center gap-1 rounded-lg bg-muted p-1", className)}
    >
      <legend className="sr-only">{label}</legend>
      {options.map((o) => (
        <Button
          key={o.value}
          type="button"
          size="sm"
          variant={value === o.value ? "outline" : "ghost"}
          aria-pressed={value === o.value}
          className={cn("pointer-coarse:h-10", value === o.value && "shadow-xs")}
          onClick={() => {
            onChange(o.value);
          }}
        >
          {o.label}
        </Button>
      ))}
    </fieldset>
  );
}

const CHIP: Record<Verdict, { className: string; icon: typeof Equal }> = {
  better: { className: "bg-success-soft text-success", icon: ArrowUpRight },
  same: { className: "bg-muted text-muted-foreground", icon: Equal },
  worse: { className: "bg-warning-soft text-warning", icon: ArrowDownRight },
};

/** Earns more / Same as yours / Earns less, with an icon so color isn't the only cue. */
export function VerdictChip({ verdict, label }: { verdict: Verdict; label?: string }) {
  const chip = CHIP[verdict];
  const Icon = chip.icon;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        chip.className,
      )}
    >
      <Icon aria-hidden="true" className="size-3" />
      {label ?? VERDICT_LABEL[verdict]}
    </span>
  );
}

/**
 * Which spending the values use. While typical U.S. spending fills in for what you
 * haven't logged, offers "Use only my spending" (basis "logged").
 */
export function BasisNote({
  basis,
  chosen = "auto",
  onChoose,
}: {
  basis: SpendingBasis;
  chosen?: Basis;
  onChoose?: (next: Basis) => void;
}) {
  const id = useId();
  const source = typicalSourceText(basis);
  const toggle = onChoose && canUseOnlyLogged(basis, chosen);
  return (
    <InlineNotice
      title={basisText(basis)}
      action={
        toggle ? (
          <label
            htmlFor={id}
            className="flex min-h-9 cursor-pointer items-center gap-2 text-sm font-medium pointer-coarse:min-h-11"
          >
            <input
              id={id}
              type="checkbox"
              className="size-4 accent-primary"
              checked={chosen === "logged"}
              onChange={(e) => {
                onChoose(e.target.checked ? "logged" : "auto");
              }}
            />
            Use only my spending
          </label>
        ) : undefined
      }
    >
      {chosen === "logged"
        ? "Only the spending you've logged counts, so categories you haven't logged show no yearly value."
        : source}
    </InlineNotice>
  );
}

/** Card art, name, Last verified, and the key numbers (net and first year first). */
export function CompareHeader({
  result,
  actions,
  compact = false,
}: {
  result: FitResult;
  actions?: ReactNode;
  compact?: boolean;
}) {
  const card = result.card;
  const tone = (cents: number) =>
    cents > 0 ? "text-success" : cents < 0 ? "text-warning" : "text-foreground";
  const numbers: { label: string; value: string; className?: string; hint?: string }[] = [
    {
      label: "Net a year after the fee",
      value: signedUsd(result.steady_state_net_cents),
      className: tone(result.steady_state_net_cents),
    },
    {
      label: "First-year value",
      value: signedUsd(result.first_year_net_cents),
      className: tone(result.first_year_net_cents),
    },
    {
      label: "Annual fee",
      value: feeText(result.annual_fee_cents),
      hint:
        result.first_year_fee_cents !== result.annual_fee_cents
          ? `${feeText(result.first_year_fee_cents)} the first year`
          : undefined,
    },
    {
      label: "Sign-up bonus",
      value: result.signup_bonus_reachable === null ? "None" : formatUsd(result.signup_bonus_cents),
      hint:
        result.signup_bonus_reachable === false
          ? "More than you usually spend in time"
          : result.signup_bonus_reachable
            ? "Reachable on your spending"
            : undefined,
    },
  ];
  return (
    <div
      className={cn(
        "flex flex-col gap-5 rounded-xl bg-card p-5 shadow-xs ring-1 ring-foreground/8",
        !compact && "md:flex-row md:items-center",
      )}
    >
      <div className={cn("w-full shrink-0", compact ? "max-w-48" : "max-w-56")}>
        <GenericCard
          name={card.name}
          issuer={card.issuer}
          network={card.network}
          color={card.color}
          annualFeeCents={result.annual_fee_cents}
          size={compact ? "sm" : "md"}
        />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold">{card.name}</h2>
          <p className="text-sm text-muted-foreground">
            {card.issuer} · {card.program.name}
          </p>
          <LastVerifiedBadge date={card.last_verified_on} />
        </div>
        <dl
          className={cn("grid grid-cols-2 gap-x-4 gap-y-3", !compact && "sm:grid-cols-4")}
          aria-label={`${card.name} key numbers`}
        >
          {numbers.map((n) => (
            <div key={n.label} className="flex flex-col">
              <dt className="text-xs text-muted-foreground">{n.label}</dt>
              <dd className={cn("text-lg font-semibold tabular-nums", n.className)}>{n.value}</dd>
              {n.hint ? <dd className="text-xs text-muted-foreground">{n.hint}</dd> : null}
            </div>
          ))}
        </dl>
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </div>
    </div>
  );
}

const VERDICT_BOX = {
  good: "bg-success-soft ring-success/25",
  mixed: "bg-primary-soft ring-primary/20",
  poor: "bg-muted ring-foreground/8",
} as const;

/** The plain answer, then where it earns more than your cards (each line names your card). */
export function FitVerdictBanner({ result }: { result: FitResult }) {
  const verdict = fitVerdict(result);
  const lines = earnsMoreLines(result);
  return (
    <section
      aria-label="Verdict"
      className={cn("flex flex-col gap-3 rounded-xl p-5 ring-1", VERDICT_BOX[verdict.tone])}
    >
      <div className="flex flex-col gap-1">
        <p className="text-lg font-semibold">{verdict.title}</p>
        <p className="text-sm text-foreground/85">{verdict.detail}</p>
      </div>
      {lines.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <h3 className="text-sm font-medium">Where it earns more</h3>
          <ul className="flex flex-col gap-1 text-sm">
            {lines.map((line) => (
              <li key={line} className="flex gap-2">
                <ArrowUpRight aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function Meter({ pct, label }: { pct: number; label: string }) {
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      className="h-2 w-full overflow-hidden rounded-full bg-muted"
    >
      <div className="h-full rounded-full bg-primary" style={{ width: `${String(pct)}%` }} />
    </div>
  );
}

/** Reward overlap (rates, no spending needed) and spending overlap, side by side. */
export function OverlapMeasures({
  result,
  source,
}: {
  result: FitResult;
  source: SpendingBasis["source"];
}) {
  const { better, same, worse } = result.rate_overlap;
  const total = better + same + worse;
  const covered = same + worse;
  const coveredPct = total > 0 ? Math.round((covered * 100) / total) : 0;
  const winPct = spendingWinPct(result);
  // Both measures headline the overlap (what your cards already cover), so they read the
  // same way; the sentence under each says where the card adds something.
  const keptPct = winPct === null ? null : 100 - winPct;
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <div className="flex flex-col gap-2 rounded-xl bg-card p-5 shadow-xs ring-1 ring-foreground/8">
        <h3 className="text-sm font-medium text-muted-foreground">Reward overlap</h3>
        <p className="text-2xl font-semibold tabular-nums">
          {total > 0 ? `${String(covered)} of ${String(total)}` : "–"}
          <span className="ml-1.5 text-sm font-normal text-muted-foreground">
            categories your cards already cover
          </span>
        </p>
        {total > 0 ? <Meter pct={coveredPct} label="Categories your cards already cover" /> : null}
        <p className="text-sm">{rateOverlapText(result)}</p>
        <p className="text-xs text-muted-foreground">
          Compares earn rates only, so it holds even with no spending logged.
        </p>
      </div>
      <div className="flex flex-col gap-2 rounded-xl bg-card p-5 shadow-xs ring-1 ring-foreground/8">
        <h3 className="text-sm font-medium text-muted-foreground">Spending overlap</h3>
        <p className="text-2xl font-semibold tabular-nums">
          {keptPct === null ? "No spending" : `${String(keptPct)}%`}
          {keptPct === null ? null : (
            <span className="ml-1.5 text-sm font-normal text-muted-foreground">
              of spending your cards already cover
            </span>
          )}
        </p>
        {keptPct === null ? null : (
          <Meter pct={keptPct} label="Spending your cards already cover" />
        )}
        <p className="text-sm">{spendingOverlapText(result, source)}</p>
        <p className="text-xs text-muted-foreground">
          Weighs each category by what you spend there, so heavy spending in one strong category
          counts.
        </p>
      </div>
    </div>
  );
}

function YourBest({ rate }: { rate: CategoryRate }) {
  if (!rate.your_best) return <span className="text-muted-foreground">No card yet</span>;
  const notes = rateNotes(rate.your_best);
  return (
    <span className="flex flex-col">
      <span>
        <span className="font-medium tabular-nums">{cpd(rate.your_best.cents_per_dollar)}</span> on
        your {rate.your_best.name}
      </span>
      {notes ? <span className="text-xs text-muted-foreground">{notes}</span> : null}
    </span>
  );
}

function ThisCard({ rate }: { rate: CategoryRate }) {
  const notes = rateNotes(rate.candidate);
  return (
    <span className="flex flex-col">
      <span className="font-medium tabular-nums">{cpd(rate.candidate.cents_per_dollar)}</span>
      {notes ? <span className="text-xs text-muted-foreground">{notes}</span> : null}
    </span>
  );
}

function spendText(cents: number): string {
  return cents > 0 ? `${formatUsd(cents)} a year` : "None";
}

function gainText(cents: number): string {
  return cents === 0 ? "–" : signedUsd(cents);
}

const FILTERS: readonly RateFilter[] = ["focus", "all", "better", "same", "worse"];

/**
 * Category by category: this card's rate, your best card there (named), the difference,
 * your spending and the yearly gain. A table on wide screens; one card per category on
 * phones. Defaults to what matters (everything it does better plus your top spending).
 */
export function RateComparison({
  result,
  source,
}: {
  result: FitResult;
  source: SpendingBasis["source"];
}) {
  const [filter, setFilter] = useState<RateFilter>("focus");
  const rows = filterRates(result.rates, filter);
  const counts: Record<RateFilter, number> = {
    focus: filterRates(result.rates, "focus").length,
    all: result.rates.length,
    better: result.rate_overlap.better,
    same: result.rate_overlap.same,
    worse: result.rate_overlap.worse,
  };
  const spendHeader = source === "transactions" ? "Your spending" : "Spending used";
  return (
    <div className="flex flex-col gap-4">
      <Segmented
        label="Show categories"
        value={filter}
        onChange={setFilter}
        options={FILTERS.map((f) => ({
          value: f,
          label: (
            <>
              {RATE_FILTER_LABEL[f]}
              <span className="ml-1 text-muted-foreground tabular-nums">{counts[f]}</span>
            </>
          ),
        }))}
      />
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No categories here.</p>
      ) : (
        <>
          <div className="hidden overflow-x-auto rounded-xl bg-card shadow-xs ring-1 ring-foreground/8 lg:block">
            <table className="w-full text-sm">
              <caption className="sr-only">
                {result.card.name}&apos;s value per $1 by category against your best card there
              </caption>
              <thead className="text-left text-muted-foreground">
                <tr>
                  <th scope="col" className="p-3 pl-4 font-medium">
                    Category
                  </th>
                  <th scope="col" className="p-3 font-medium">
                    This card
                  </th>
                  <th scope="col" className="p-3 font-medium">
                    Your best card
                  </th>
                  <th scope="col" className="p-3 font-medium">
                    Difference
                  </th>
                  <th scope="col" className="p-3 text-right font-medium">
                    {spendHeader}
                  </th>
                  <th scope="col" className="p-3 pr-4 text-right font-medium">
                    Yearly gain
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.category.slug} className="border-t border-border/70 align-top">
                    <th scope="row" className="p-3 pl-4 text-left font-medium">
                      {r.category.name}
                    </th>
                    <td className="p-3">
                      <ThisCard rate={r} />
                    </td>
                    <td className="p-3">
                      <YourBest rate={r} />
                    </td>
                    <td className="p-3">
                      <span className="flex flex-col items-start gap-1">
                        <VerdictChip verdict={r.verdict} />
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {signedCpd(r.edge_cents_per_dollar)} per $1
                        </span>
                      </span>
                    </td>
                    <td className="p-3 text-right tabular-nums">{spendText(r.spend_cents)}</td>
                    <td
                      className={cn(
                        "p-3 pr-4 text-right font-medium tabular-nums",
                        r.gain_cents > 0 && "text-success",
                        r.gain_cents < 0 && "text-warning",
                      )}
                    >
                      {gainText(r.gain_cents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="flex flex-col gap-3 lg:hidden" aria-label="Rates by category">
            {rows.map((r) => (
              <li
                key={r.category.slug}
                className="flex flex-col gap-3 rounded-xl bg-card p-4 shadow-xs ring-1 ring-foreground/8"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h4 className="font-medium">{r.category.name}</h4>
                    <p className="text-xs text-muted-foreground">
                      {spendHeader}: {spendText(r.spend_cents)}
                    </p>
                  </div>
                  <VerdictChip verdict={r.verdict} />
                </div>
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <dt className="text-xs text-muted-foreground">This card</dt>
                    <dd>
                      <ThisCard rate={r} />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Your best card</dt>
                    <dd>
                      <YourBest rate={r} />
                    </dd>
                  </div>
                </dl>
                <div className="flex flex-wrap justify-between gap-2 border-t pt-3 text-xs text-muted-foreground tabular-nums">
                  <span>{signedCpd(r.edge_cents_per_dollar)} per $1</span>
                  <span
                    className={cn(
                      "font-medium",
                      r.gain_cents > 0 && "text-success",
                      r.gain_cents < 0 && "text-warning",
                    )}
                  >
                    {r.gain_cents === 0 ? "No change a year" : `${signedUsd(r.gain_cents)} a year`}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {filter === "focus" && counts.all > rows.length ? (
        <div>
          <Button
            variant="outline"
            className="pointer-coarse:h-11"
            onClick={() => {
              setFilter("all");
            }}
          >
            Show all {counts.all} categories
          </Button>
        </div>
      ) : null}
    </div>
  );
}

const gainConfig = {
  gain: { label: "Earns more than your card", color: "var(--chart-earned)" },
  loss: { label: "Your card earns more", color: "var(--chart-missed)" },
} satisfies ChartConfig;

interface BarLabelProps {
  x?: number | string;
  y?: number | string;
  width?: number | string;
  height?: number | string;
  value?: number | string | boolean | null;
  index?: number;
}

/**
 * Gains by category as diverging bars: on your spending ($ a year) or by rate (¢ per $1).
 * Defaults to spending when it changes anything, otherwise rates (so it shows even with
 * no spending). Gains and losses differ by side, color and a signed label.
 */
export function GainsChart({ result }: { result: FitResult }) {
  const spendingHas = hasSpendingGains(result);
  const [mode, setMode] = useState<GainMode>(spendingHas ? "spending" : "rate");
  const bars = gainBars(result, mode);
  const fellBack = mode === "spending" && !spendingHas;
  const unit = (v: number) =>
    mode === "spending" && !fellBack ? `$${String(Math.round(v))}` : `${String(v)}¢`;
  const data = bars.map((b) => ({
    ...b,
    gain: b.value > 0 ? b.value : 0,
    loss: b.value < 0 ? b.value : 0,
  }));
  const renderLabel = (props: BarLabelProps, gainSide: boolean) => {
    const x = Number(props.x ?? 0);
    const y = Number(props.y ?? 0);
    const w = Number(props.width ?? 0);
    const h = Number(props.height ?? 0);
    const bar = bars[props.index ?? -1];
    if (!bar || bar.value === 0 || bar.value > 0 !== gainSide) return null;
    const positive = bar.value > 0;
    const end = positive ? Math.max(x, x + w) + 6 : Math.min(x, x + w) - 6;
    return (
      <text
        x={end}
        y={y + h / 2}
        dominantBaseline="central"
        textAnchor={positive ? "start" : "end"}
        className="fill-foreground text-xs tabular-nums"
      >
        {bar.label}
      </text>
    );
  };
  return (
    <div className="flex flex-col gap-4">
      <Segmented
        label="Measure gains"
        value={mode}
        onChange={setMode}
        options={[
          { value: "spending", label: "On your spending ($ a year)" },
          { value: "rate", label: "By rate (¢ per $1)" },
        ]}
      />
      {fellBack ? (
        <p className="text-sm text-muted-foreground">
          It doesn&apos;t change any yearly value on this spending, so these are the rate
          differences.
        </p>
      ) : null}
      {bars.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          It earns the same as your best card in every category.
        </p>
      ) : (
        <figure className="flex flex-col gap-2">
          <figcaption className="text-xs text-muted-foreground">
            Right and green: it earns more than your best card there. Left and orange: your card
            earns more.
          </figcaption>
          <ChartContainer
            config={gainConfig}
            className="aspect-auto w-full"
            style={{ height: bars.length * 36 + 32 }}
            aria-hidden="true"
          >
            <BarChart data={data} layout="vertical" margin={{ left: 8, right: 16 }}>
              <XAxis
                type="number"
                hide
                domain={[
                  (min: number) => Math.min(0, min * 1.6),
                  (max: number) => Math.max(0, max * 1.6),
                ]}
                tickFormatter={unit}
              />
              <YAxis
                type="category"
                dataKey="category"
                tickLine={false}
                axisLine={false}
                width={120}
              />
              <ReferenceLine x={0} stroke="var(--border)" />
              <ChartTooltip
                cursor={false}
                content={({ active, label }) => {
                  const bar = active ? bars.find((b) => b.category === label) : undefined;
                  return bar ? (
                    <div className="rounded-lg border bg-background px-2.5 py-1.5 text-xs shadow-xl">
                      <p className="font-medium">{bar.category}</p>
                      <p className="tabular-nums">{bar.label}</p>
                      <p className="text-muted-foreground">{bar.detail}</p>
                    </div>
                  ) : null;
                }}
              />
              <Bar dataKey="gain" stackId="v" fill="var(--color-gain)" radius={4} maxBarSize={20}>
                <LabelList dataKey="gain" content={(p: BarLabelProps) => renderLabel(p, true)} />
              </Bar>
              <Bar dataKey="loss" stackId="v" fill="var(--color-loss)" radius={4} maxBarSize={20}>
                <LabelList dataKey="loss" content={(p: BarLabelProps) => renderLabel(p, false)} />
              </Bar>
            </BarChart>
          </ChartContainer>
          <ul className="sr-only" aria-label="Gains by category">
            {bars.map((b) => (
              <li key={b.slug}>
                {b.category}: {b.label}. {b.detail}.
              </li>
            ))}
          </ul>
        </figure>
      )}
    </div>
  );
}

/** Bonus, credits, new programs and pooling: what else it brings. */
export function FitExtras({ result }: { result: FitResult }) {
  return (
    <div className="flex flex-col gap-3 text-sm">
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
        <dt className="text-muted-foreground">Sign-up bonus</dt>
        <dd>
          {result.signup_bonus_reachable === null
            ? "None listed"
            : `${formatUsd(result.signup_bonus_cents)}${
                result.signup_bonus_reachable
                  ? " (reachable on your spending)"
                  : " (more than you usually spend in the time allowed)"
              }`}
        </dd>
        <dt className="text-muted-foreground">Credits and awards</dt>
        <dd>{formatUsd(result.benefits_cents)} a year at your usage</dd>
        <dt className="text-muted-foreground">Rewards it adds</dt>
        <dd>{signedUsd(result.marginal_rewards_cents)} a year before the fee</dd>
        <dt className="text-muted-foreground">First-year fee</dt>
        <dd>{formatUsd(result.first_year_fee_cents)}</dd>
      </dl>
      {result.new_programs.length > 0 ? (
        <p>New program: {result.new_programs.map((p) => p.name).join(", ")}</p>
      ) : null}
      {result.pooling_unlocks.map((p) => (
        <p key={p.user_card_id}>
          Your {p.card_name} would earn {p.to_program.name} instead of {p.from_program.name} (
          {signedUsd(p.extra_cents)} a year).
        </p>
      ))}
    </div>
  );
}
