"use client";

import { Check, Equal, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { CardSwatch } from "@/components/card-swatch";
import { GenericCard } from "@/components/generic-card";
import { Button } from "@/components/ui/button";
import {
  coverageRows,
  listing,
  rateText,
  visibleRows,
  type Coverage,
  type CoverageCard,
  type MatrixCell,
  type MatrixRow,
} from "@rp/shared/coverage";
import { formatUsd } from "@rp/shared/format";
import { findCardHref } from "@rp/shared/next-card";
import { cn } from "@/lib/utils";

function StatusBadge({ row }: { row: MatrixRow }) {
  if (row.status === "gap") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-warning-soft px-2 py-0.5 text-xs font-medium text-warning">
        <TriangleAlert aria-hidden="true" className="size-3" />
        Gap
      </span>
    );
  }
  if (row.status === "overlap") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
        <Equal aria-hidden="true" className="size-3" />
        Overlap
      </span>
    );
  }
  return null;
}

function spendText(row: MatrixRow): string {
  return row.spendCents > 0 ? `${formatUsd(row.spendCents)} a year` : "No spending yet";
}

/** The best card's edge over the runner-up, in words. */
function edgeText(row: MatrixRow): string | null {
  if (row.status !== "covered" || !row.runnerUp) return null;
  if (row.gainCents > 0) return `+${formatUsd(row.gainCents)} a year`;
  if (row.gainPerDollar !== "0") return `+${rateText(row.gainPerDollar)} per $1`;
  return null;
}

function Cell({ cell, card }: { cell: MatrixCell | null; card: CoverageCard }) {
  if (!cell) return <span className="text-muted-foreground">–</span>;
  const label = cell.best
    ? `${card.name}: ${rateText(cell.rate)} per $1, the best card here`
    : cell.tie
      ? `${card.name}: ${rateText(cell.rate)} per $1, tied for best`
      : `${card.name}: ${rateText(cell.rate)} per $1`;
  return (
    <span
      title={cell.reasons.join(" · ") || undefined}
      className={cn(
        "inline-flex min-w-16 items-center justify-center gap-1 rounded-lg px-2 py-1.5 tabular-nums",
        cell.best && "bg-primary-soft font-semibold text-primary ring-1 ring-primary/25",
        cell.tie && "bg-primary-soft/60 font-medium text-foreground ring-1 ring-primary/15",
        !cell.best && !cell.tie && cell.baseOnly && "text-muted-foreground",
      )}
    >
      <span className="sr-only">{label}</span>
      <span aria-hidden="true">{rateText(cell.rate)}</span>
      {cell.best ? <Check aria-hidden="true" className="size-3.5" /> : null}
      {cell.tie ? <Equal aria-hidden="true" className="size-3.5 text-muted-foreground" /> : null}
    </span>
  );
}

function Matrix({ data, rows }: { data: Coverage; rows: MatrixRow[] }) {
  return (
    <div className="overflow-x-auto rounded-xl bg-card shadow-xs ring-1 ring-foreground/8">
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">
          Cents earned per $1 by each of your cards, by category, most spending first
        </caption>
        <thead>
          <tr className="align-bottom">
            <th scope="col" className="w-64 p-4 text-left font-medium text-muted-foreground">
              Category
            </th>
            {data.cards.map((card) => (
              <th key={card.id} scope="col" className="min-w-24 px-2 pt-4 pb-3 font-normal">
                <div className="mx-auto flex max-w-32 flex-col items-center gap-2">
                  <div aria-hidden="true" className="w-24 xl:w-28">
                    <GenericCard
                      name={card.name}
                      issuer={card.issuer}
                      network={card.network}
                      color={card.color}
                      annualFeeCents={card.annual_fee_cents}
                      size="sm"
                      tilt={false}
                    />
                  </div>
                  <span className="line-clamp-2 text-center text-xs font-medium">{card.name}</span>
                </div>
              </th>
            ))}
            <th scope="col" className="p-4 text-right font-medium text-muted-foreground">
              Best card&apos;s edge
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const edge = edgeText(row);
            return (
              <tr key={row.slug} className="border-t border-border/70">
                <th scope="row" className="p-4 text-left font-normal">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-medium">{row.name}</span>
                    <StatusBadge row={row} />
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {spendText(row)}
                  </span>
                  {row.catchAll ? (
                    <span className="block text-xs text-muted-foreground">
                      Via your catch-all card
                    </span>
                  ) : null}
                </th>
                {row.cells.map((cell, i) => {
                  const card = data.cards[i];
                  return card ? (
                    <td key={card.id} className="px-2 py-2 text-center">
                      <Cell cell={cell} card={card} />
                    </td>
                  ) : null;
                })}
                <td className="p-4 text-right text-sm whitespace-nowrap tabular-nums">
                  {row.status === "gap" ? (
                    <Link
                      href={findCardHref(row.slug)}
                      className="font-medium text-primary underline-offset-4 hover:underline"
                    >
                      Find a card
                      <span className="sr-only"> for {row.name}</span>
                    </Link>
                  ) : row.status === "overlap" ? (
                    <span className="text-muted-foreground">Tied</span>
                  ) : edge ? (
                    <span className="font-medium text-success">{edge}</span>
                  ) : (
                    <span className="text-muted-foreground">–</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function PhoneRow({ row, cards }: { row: MatrixRow; cards: Map<string, CoverageCard> }) {
  const best = row.best;
  const bestCard = best ? cards.get(best.user_card_id) : undefined;
  const edge = edgeText(row);
  const tied = row.status === "overlap" ? row.leaders : [];
  return (
    <li className="flex flex-col gap-3 rounded-xl bg-card p-4 shadow-xs ring-1 ring-foreground/8">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-medium">{row.name}</h3>
          <p className="text-xs text-muted-foreground">{spendText(row)}</p>
        </div>
        <StatusBadge row={row} />
      </div>
      {best && bestCard && best.cents_per_dollar !== "0" ? (
        <div className="flex items-center gap-3">
          {tied.length > 1 ? (
            <span className="flex shrink-0 -space-x-4">
              {tied.slice(0, 3).map((c) => {
                const card = cards.get(c.user_card_id);
                return card ? (
                  <CardSwatch
                    key={c.user_card_id}
                    issuer={card.issuer}
                    color={card.color}
                    name={card.name}
                    annualFeeCents={card.annual_fee_cents}
                    className="w-9"
                  />
                ) : null;
              })}
            </span>
          ) : (
            <CardSwatch
              issuer={bestCard.issuer}
              color={bestCard.color}
              name={bestCard.name}
              annualFeeCents={bestCard.annual_fee_cents}
              className="w-9"
            />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">
              {tied.length > 1
                ? listing(
                    tied.map((c) => c.name),
                    2,
                  )
                : best.name}
            </p>
            <p className="text-xs text-muted-foreground">
              {tied.length > 1
                ? "Tied: any of these works"
                : row.catchAll
                  ? "Via your catch-all card"
                  : (best.reasons[0] ?? best.program.name)}
            </p>
          </div>
          <span
            className={cn(
              "shrink-0 text-base font-semibold tabular-nums",
              row.status === "covered" && "text-primary",
            )}
          >
            {rateText(best.cents_per_dollar)}
            <span className="sr-only"> per $1</span>
          </span>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">None of your cards earns anything here.</p>
      )}
      {row.status === "covered" && row.runnerUp ? (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t pt-3 text-xs text-muted-foreground">
          <span>
            Next best: {row.runnerUp.name} · {rateText(row.runnerUp.cents_per_dollar)}
          </span>
          {edge ? <span className="font-medium text-success">{edge}</span> : null}
        </div>
      ) : null}
      {row.status === "gap" ? (
        <Link
          href={findCardHref(row.slug)}
          className="-my-1 inline-flex min-h-11 items-center self-start text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          Find a card for {row.name}
        </Link>
      ) : null}
    </li>
  );
}

function Legend({ threshold }: { threshold: string }) {
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground">
      <li className="flex items-center gap-1.5">
        <span className="inline-flex items-center gap-1 rounded-md bg-primary-soft px-1.5 py-0.5 font-semibold text-primary ring-1 ring-primary/25">
          4¢ <Check aria-hidden="true" className="size-3" />
        </span>
        Best card
      </li>
      <li className="flex items-center gap-1.5">
        <span className="inline-flex items-center gap-1 rounded-md bg-primary-soft/60 px-1.5 py-0.5 font-medium text-foreground ring-1 ring-primary/15">
          2¢ <Equal aria-hidden="true" className="size-3" />
        </span>
        Tied: the cards overlap
      </li>
      <li className="flex items-center gap-1.5">
        <span className="px-1.5 py-0.5">1¢</span>
        Grey: the card&apos;s everywhere rate
      </li>
      <li className="flex items-center gap-1.5">
        <span className="inline-flex items-center gap-1 rounded-full bg-warning-soft px-2 py-0.5 font-medium text-warning">
          <TriangleAlert aria-hidden="true" className="size-3" />
          Gap
        </span>
        No card earns {rateText(threshold)} per $1
      </li>
    </ul>
  );
}

/**
 * Categories (most spending first) by your cards: the value each card earns per $1, the
 * best card, overlaps and gaps. A matrix on wide screens; one compact card per category
 * on phones (never sideways scrolling).
 */
export function CoverageMap({ data }: { data: Coverage }) {
  const [showAll, setShowAll] = useState(false);
  const all = coverageRows(data);
  const { rows, hidden } = visibleRows(all, showAll);
  const cards = new Map(data.cards.map((c) => [c.id, c]));
  return (
    <div className="flex flex-col gap-4">
      <div className="hidden lg:block">
        <Legend threshold={data.gap_threshold} />
      </div>
      <div className="hidden lg:block">
        <Matrix data={data} rows={rows} />
      </div>
      <ul className="flex flex-col gap-3 lg:hidden">
        {rows.map((row) => (
          <PhoneRow key={row.slug} row={row} cards={cards} />
        ))}
      </ul>
      {hidden > 0 || showAll ? (
        <div>
          <Button
            variant="outline"
            className="pointer-coarse:h-11"
            aria-expanded={showAll}
            onClick={() => {
              setShowAll(!showAll);
            }}
          >
            {showAll ? "Show fewer categories" : `Show all ${all.length} categories`}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
