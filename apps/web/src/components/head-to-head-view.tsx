"use client";

import { unwrap } from "@rp/api-client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowUpRight, Trophy } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { useCatalogCards, CardPicker } from "@/components/card-picker";
import { CardSwatch } from "@/components/card-swatch";
import {
  BasisNote,
  CompareHeader,
  CompareSpending,
  Segmented,
  useCompareQuery,
  useCompareSpending,
} from "@/components/compare-parts";
import { useWalletCards } from "@/components/spending-controls";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Section, SectionStack } from "@/components/ui/section";
import { ErrorBlock, LoadingBlock } from "@/components/ui/status-blocks";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/auth";
import {
  cpd,
  headToHead,
  type FitResult,
  type HeadToHeadRow,
  type RateCard,
  type Winner,
} from "@rp/shared/compare";
import { earnsMoreLines, rateNotes, winnerName, winsText } from "@rp/shared/compare-view";
import { feeText } from "@rp/shared/card-format";
import { formatUsd } from "@rp/shared/format";
import { compareHref } from "@rp/shared/next-card";
import { signedUsd } from "@rp/shared/recommendations";
import { cn } from "@/lib/utils";

type RowFilter = "focus" | "all";

/** One side's pick: the chosen card with "Change", or the catalog search. */
function Slot({
  label,
  slug,
  other,
  held,
  onPick,
}: {
  label: string;
  slug: string;
  other: string;
  held: readonly string[];
  onPick: (slug: string) => void;
}) {
  const catalog = useCatalogCards();
  const card = catalog.data?.cards.find((c) => c.slug === slug);
  return (
    <section
      aria-label={label}
      className="flex flex-col gap-3 rounded-xl bg-card p-5 shadow-xs ring-1 ring-foreground/8"
    >
      <h3 className="text-sm font-medium text-muted-foreground">{label}</h3>
      {slug ? (
        <div className="flex items-center gap-3">
          {card ? (
            <CardSwatch
              issuer={card.issuer}
              color={card.color}
              name={card.name}
              annualFeeCents={card.annual_fee_cents}
            />
          ) : null}
          <span className="min-w-0 flex-1">
            <span className="block font-medium">{card?.name ?? slug}</span>
            {card ? (
              <span className="block text-xs text-muted-foreground">
                {card.issuer} · {feeText(card.annual_fee_cents)}
              </span>
            ) : null}
          </span>
          <Button
            variant="outline"
            size="sm"
            className="pointer-coarse:h-11"
            onClick={() => {
              onPick("");
            }}
          >
            Change<span className="sr-only"> {label.toLowerCase()}</span>
          </Button>
        </div>
      ) : (
        <CardPicker onPick={onPick} exclude={[...held, other]} />
      )}
    </section>
  );
}

function Rate({
  card,
  gainCents,
  win,
}: {
  card: RateCard;
  gainCents: number | null;
  win: boolean;
}) {
  const notes = rateNotes(card);
  return (
    <span
      className={cn(
        "inline-flex flex-col rounded-lg px-2 py-1",
        win && "bg-primary-soft ring-1 ring-primary/25",
      )}
    >
      <span className={cn("tabular-nums", win ? "font-semibold text-primary" : "font-medium")}>
        {cpd(card.cents_per_dollar)}
        {win ? <span className="sr-only"> (best here)</span> : null}
      </span>
      {notes ? <span className="text-xs text-muted-foreground">{notes}</span> : null}
      {gainCents !== null && gainCents !== 0 ? (
        <span
          className={cn("text-xs tabular-nums", gainCents > 0 ? "text-success" : "text-warning")}
        >
          {signedUsd(gainCents)} a year
        </span>
      ) : null}
    </span>
  );
}

function yourText(row: HeadToHeadRow): string {
  return row.yourBest
    ? `${cpd(row.yourBest.cents_per_dollar)} on your ${row.yourBest.name}`
    : "No card yet";
}

const winIs = (row: HeadToHeadRow, w: Winner) => row.winner === w;

/** Each category: card A, card B, your best card, the winner, and each card's yearly gain. */
function HeadToHeadTable({ a, b }: { a: FitResult; b: FitResult }) {
  const h = headToHead(a, b);
  const [filter, setFilter] = useState<RowFilter>("focus");
  const focus = h.rows.filter((r) => r.winner !== "tie" || r.spendCents > 0);
  const rows = filter === "all" || focus.length === 0 ? h.rows : focus;
  const an = a.card.name;
  const bn = b.card.name;
  return (
    <div className="flex flex-col gap-4">
      <Segmented
        label="Show categories"
        value={filter}
        onChange={setFilter}
        options={[
          { value: "focus", label: "Where they differ or you spend" },
          { value: "all", label: `All ${String(h.rows.length)}` },
        ]}
      />
      <div className="hidden overflow-x-auto rounded-xl bg-card shadow-xs ring-1 ring-foreground/8 lg:block">
        <table className="w-full text-sm">
          <caption className="sr-only">
            {an} and {bn} by category, with your best card there
          </caption>
          <thead className="text-left text-muted-foreground">
            <tr>
              <th scope="col" className="p-3 pl-4 font-medium">
                Category
              </th>
              <th scope="col" className="p-3 font-medium">
                {an}
              </th>
              <th scope="col" className="p-3 font-medium">
                {bn}
              </th>
              <th scope="col" className="p-3 font-medium">
                Your best card
              </th>
              <th scope="col" className="p-3 pr-4 font-medium">
                Winner
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.slug} className="border-t border-border/70 align-top">
                <th scope="row" className="p-3 pl-4 text-left font-normal">
                  <span className="block font-medium">{r.category}</span>
                  <span className="block text-xs text-muted-foreground">
                    {r.spendCents > 0 ? `${formatUsd(r.spendCents)} a year` : "No spending"}
                  </span>
                </th>
                <td className="p-3">
                  <Rate card={r.a} gainCents={r.gainACents} win={winIs(r, "a")} />
                </td>
                <td className="p-3">
                  <Rate card={r.b} gainCents={r.gainBCents} win={winIs(r, "b")} />
                </td>
                <td className="p-3">
                  <span
                    className={cn(
                      "inline-flex rounded-lg px-2 py-1",
                      winIs(r, "yours") && "bg-muted font-medium ring-1 ring-foreground/10",
                    )}
                  >
                    {yourText(r)}
                  </span>
                </td>
                <td className="p-3 pr-4 font-medium">{winnerName(r, an, bn)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="flex flex-col gap-3 lg:hidden" aria-label="Categories head to head">
        {rows.map((r) => (
          <li
            key={r.slug}
            className="flex flex-col gap-3 rounded-xl bg-card p-4 shadow-xs ring-1 ring-foreground/8"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h4 className="font-medium">{r.category}</h4>
                <p className="text-xs text-muted-foreground">
                  {r.spendCents > 0 ? `${formatUsd(r.spendCents)} a year` : "No spending"}
                </p>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-medium">
                <Trophy aria-hidden="true" className="size-3.5 text-primary" />
                {winnerName(r, an, bn)}
              </span>
            </div>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">{an}</dt>
                <dd>
                  <Rate card={r.a} gainCents={r.gainACents} win={winIs(r, "a")} />
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">{bn}</dt>
                <dd>
                  <Rate card={r.b} gainCents={r.gainBCents} win={winIs(r, "b")} />
                </dd>
              </div>
            </dl>
            <p className="border-t pt-3 text-xs text-muted-foreground">Yours: {yourText(r)}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Highlights({ result }: { result: FitResult }) {
  const lines = earnsMoreLines(result);
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-card p-5 shadow-xs ring-1 ring-foreground/8">
      <h3 className="font-medium">{result.card.name} vs your cards</h3>
      {lines.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Your cards already match or beat it in every category.
        </p>
      ) : (
        <ul className="flex flex-col gap-1 text-sm">
          {lines.map((line) => (
            <li key={line} className="flex gap-2">
              <ArrowUpRight aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
              <span>{line}</span>
            </li>
          ))}
        </ul>
      )}
      <Link
        href={compareHref(result.card.slug)}
        className="mt-1 inline-flex min-h-9 items-center self-start text-sm font-medium text-primary underline-offset-4 hover:underline pointer-coarse:min-h-11"
      >
        Full comparison for {result.card.name}
      </Link>
    </div>
  );
}

/**
 * Two catalog cards you don't have, side by side and against your cards
 * (`?card=<a>&vs=<b>`). One POST /fit with both, so the categories line up.
 */
export function HeadToHeadView({ a, b }: { a: string; b: string }) {
  const setQuery = useCompareQuery();
  const { spending, setSpending, input, basis, setBasis } = useCompareSpending();
  const wallet = useWalletCards();
  const held = (wallet.data?.cards ?? [])
    .filter((c) => c.status === "open")
    .map((c) => c.card.slug);
  const ready = a !== "" && b !== "" && a !== b;
  const body = "error" in input || !ready ? null : { ...input, card_slugs: [a, b] };
  const fit = useQuery({
    queryKey: ["recommendations", "fit", body],
    queryFn: () =>
      body
        ? unwrap(api.POST("/api/v1/recommendations/fit", { body }))
        : Promise.reject(new Error("Nothing to compare yet.")),
    enabled: body !== null,
    placeholderData: keepPreviousData,
  });
  const ra = fit.data?.results.find((r) => r.card.slug === a);
  const rb = fit.data?.results.find((r) => r.card.slug === b);
  const h = ra && rb ? headToHead(ra, rb) : null;

  return (
    <SectionStack>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Slot
          label="First card"
          slug={a}
          other={b}
          held={held}
          onPick={(slug) => {
            setQuery({ card: slug || null });
          }}
        />
        <Slot
          label="Second card"
          slug={b}
          other={a}
          held={held}
          onPick={(slug) => {
            setQuery({ vs: slug });
          }}
        />
      </div>

      {!ready ? (
        <EmptyState headingLevel={3} title="Pick two cards to compare">
          {a !== "" && a === b
            ? "Those are the same card. Pick a different second card."
            : "See which one earns more where, and how both stack up against the cards you have."}
        </EmptyState>
      ) : fit.isPending && body !== null ? (
        <LoadingBlock variant="tiles" rows={4} label="Comparing" />
      ) : fit.isError ? (
        <ErrorBlock onRetry={() => void fit.refetch()} retrying={fit.isFetching}>
          {errorMessage(fit.error)}
        </ErrorBlock>
      ) : ra && rb && h && fit.data ? (
        <div className="flex flex-col gap-8" aria-busy={fit.isFetching}>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <CompareHeader result={ra} compact />
            <CompareHeader result={rb} compact />
          </div>
          <BasisNote basis={fit.data.spending_basis} chosen={basis} onChoose={setBasis} />
          <section
            aria-label="Verdict"
            className="flex flex-col gap-1 rounded-xl bg-primary-soft p-5 ring-1 ring-primary/20"
          >
            <p className="text-lg font-semibold">{h.verdict}</p>
            <p className="text-sm text-foreground/85">{winsText(h, ra.card.name, rb.card.name)}</p>
            {h.firstYearDiffCents !== 0 ? (
              <p className="text-sm text-foreground/85">
                First year: {h.firstYearDiffCents > 0 ? ra.card.name : rb.card.name} is ahead by{" "}
                {formatUsd(Math.abs(h.firstYearDiffCents))} with bonuses and credits.
              </p>
            ) : null}
          </section>
          <Section
            title="Category by category"
            description="Value per $1 for each card and your best card there. The yearly amounts are what each would add on your spending."
          >
            <HeadToHeadTable a={ra} b={rb} />
          </Section>
          <Section title="Against your cards">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Highlights result={ra} />
              <Highlights result={rb} />
            </div>
          </Section>
          <p className="text-xs text-muted-foreground">{fit.data.disclaimers.join(" ")}</p>
        </div>
      ) : null}

      {ready ? (
        <CompareSpending spending={spending} setSpending={setSpending} input={input} />
      ) : null}
    </SectionStack>
  );
}
