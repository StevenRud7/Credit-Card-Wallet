"use client";

import { unwrap, type paths } from "@rp/api-client";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { ListFilter, Receipt } from "lucide-react";
import { useDeferredValue, useState, type ReactNode } from "react";

import { ReportCodingForm } from "@/components/report-coding";
import { SELECT_CLASS, SpendingForm, TX_KEY, type Tx } from "@/components/spending-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorBlock, LoadingBlock } from "@/components/ui/status-blocks";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/auth";
import { formatDate, formatUsd } from "@/lib/format";
import { expectNoContent } from "@/lib/no-content";

export type TxFilters = NonNullable<paths["/api/v1/transactions"]["get"]["parameters"]["query"]>;

const PAGE = 50;

function Row({ tx }: { tx: Tx }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [reporting, setReporting] = useState(false);
  const remove = useMutation({
    mutationFn: () =>
      expectNoContent(
        api.DELETE("/api/v1/transactions/{transaction_id}", {
          params: { path: { transaction_id: tx.id } },
        }),
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: TX_KEY });
    },
  });
  if (editing) {
    return (
      <li className="p-4">
        <SpendingForm
          editing={tx}
          onDone={() => {
            setEditing(false);
          }}
        />
      </li>
    );
  }
  const refund = tx.kind === "refund";
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm">
      <span className="flex min-w-0 flex-[1_1_16rem] items-start justify-between gap-3">
        <span className="min-w-0">
          {tx.merchant ? (
            <Link href={`/merchants/${tx.merchant.slug}`} className="font-medium hover:underline">
              {tx.merchant_text}
            </Link>
          ) : (
            <span className="font-medium">{tx.merchant_text}</span>
          )}
          <span className="block text-xs text-muted-foreground">
            {formatDate(tx.occurred_on)} · {tx.category.name}
            {tx.category_source === "user" ? " (your choice)" : ""} ·{" "}
            {tx.card ? (tx.card.nickname ?? tx.card.name) : "Unknown card"}
            {tx.note ? ` · ${tx.note}` : ""}
          </span>
          {refund || tx.source === "quick_add" || tx.via_portal ? (
            <span className="mt-1 flex flex-wrap gap-1">
              {refund ? <Badge variant="outline">Refund</Badge> : null}
              {tx.source === "quick_add" ? <Badge variant="secondary">Quick-add</Badge> : null}
              {tx.via_portal ? <Badge variant="secondary">Portal</Badge> : null}
            </span>
          ) : null}
        </span>
        <span
          className={`shrink-0 text-right font-semibold tabular-nums ${refund ? "text-success" : ""}`}
        >
          {refund ? "−" : ""}
          {formatUsd(tx.amount_cents)}
        </span>
      </span>
      <span className="-ml-2 flex gap-1 sm:ml-0">
        {tx.merchant && tx.card && !refund ? (
          <Button
            size="sm"
            variant="ghost"
            aria-expanded={reporting}
            aria-label={`Report how ${tx.merchant_text} on ${formatDate(tx.occurred_on)} coded`}
            onClick={() => {
              setReporting((v) => !v);
            }}
          >
            Report coding
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setEditing(true);
          }}
        >
          Edit
        </Button>
        {confirm ? (
          <Button
            size="sm"
            variant="destructive"
            disabled={remove.isPending}
            onClick={() => {
              remove.mutate();
            }}
          >
            Delete
          </Button>
        ) : (
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Delete ${tx.merchant_text} on ${formatDate(tx.occurred_on)}`}
            onClick={() => {
              setConfirm(true);
            }}
          >
            Delete…
          </Button>
        )}
      </span>
      {remove.isError ? (
        <p role="alert" className="w-full text-destructive">
          {errorMessage(remove.error)}
        </p>
      ) : null}
      {reporting && tx.merchant ? (
        <div className="w-full rounded-lg border p-3">
          <ReportCodingForm
            merchant={tx.merchant}
            userCardId={tx.card?.id ?? null}
            occurredOn={tx.occurred_on}
            onDone={() => {
              setReporting(false);
            }}
          />
        </div>
      ) : null}
    </li>
  );
}

/** A list of transactions for the given filters, with totals and paging. */
export function TransactionsTable({
  filters,
  empty,
}: {
  filters: TxFilters;
  /** What to show when nothing matches (default: a short line). */
  empty?: ReactNode;
}) {
  const [page, setPage] = useState(0);
  const limit = filters.limit ?? PAGE;
  const query = useQuery({
    queryKey: [...TX_KEY, filters, page],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/transactions", {
          params: { query: { ...filters, limit, offset: page * limit } },
        }),
      ),
    placeholderData: keepPreviousData,
  });
  if (query.isPending) return <LoadingBlock rows={4} label="Loading transactions" />;
  if (query.isError) {
    return (
      <ErrorBlock onRetry={() => void query.refetch()} retrying={query.isFetching}>
        {errorMessage(query.error)}
      </ErrorBlock>
    );
  }
  const { transactions, total_count, purchases_cents, refunds_cents } = query.data;
  if (total_count === 0) {
    return empty ?? <p className="text-sm text-muted-foreground">No spending logged yet.</p>;
  }
  const pages = Math.ceil(total_count / limit);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {total_count} {total_count === 1 ? "transaction" : "transactions"} ·{" "}
        {formatUsd(purchases_cents)} spent
        {refunds_cents > 0 ? ` · ${formatUsd(refunds_cents)} refunded` : ""}
      </p>
      <ul className="flex flex-col divide-y rounded-xl bg-card shadow-xs ring-1 ring-foreground/8">
        {transactions.map((tx) => (
          <Row key={tx.id} tx={tx} />
        ))}
      </ul>
      {filters.limit === undefined && pages > 1 ? (
        <div className="flex items-center gap-2 text-sm">
          <Button
            size="sm"
            variant="outline"
            disabled={page === 0}
            onClick={() => {
              setPage((p) => p - 1);
            }}
          >
            Newer
          </Button>
          <span>
            Page {page + 1} of {pages}
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={page + 1 >= pages}
            onClick={() => {
              setPage((p) => p + 1);
            }}
          >
            Older
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function monthRange(month: string): { from?: string; to?: string } {
  if (!month) return {};
  const [y, m] = month.split("-").map(Number);
  if (!y || !m) return {};
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` };
}

export function TransactionsPanel() {
  const [month, setMonth] = useState("");
  const [cardId, setCardId] = useState("");
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const deferred = useDeferredValue(search.trim());
  const wallet = useQuery({
    queryKey: ["wallet", "cards"],
    queryFn: () => unwrap(api.GET("/api/v1/wallet/cards")),
  });
  const categories = useQuery({
    queryKey: ["catalog", "categories"],
    queryFn: () => unwrap(api.GET("/api/v1/catalog/categories")),
    staleTime: 10 * 60_000,
  });
  const filtering = Boolean(month || cardId || category || deferred);
  const filters: TxFilters = {
    ...monthRange(month),
    ...(cardId ? { user_card_id: cardId } : {}),
    ...(category ? { category } : {}),
    ...(deferred ? { q: deferred } : {}),
  };
  return (
    <div className="flex flex-col gap-4">
      <form
        role="search"
        className="grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap"
        onSubmit={(e) => {
          e.preventDefault();
        }}
      >
        <div className="col-span-2 flex min-w-0 flex-col gap-1.5 sm:col-span-1">
          <Label htmlFor="tx-month">Month</Label>
          <Input
            id="tx-month"
            type="month"
            value={month}
            onChange={(e) => {
              setMonth(e.target.value);
            }}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor="tx-card">Card</Label>
          <select
            id="tx-card"
            className={SELECT_CLASS}
            value={cardId}
            onChange={(e) => {
              setCardId(e.target.value);
            }}
          >
            <option value="">All cards</option>
            {(wallet.data?.cards ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.nickname ? `${c.nickname} · ${c.card.name}` : c.card.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor="tx-category">Category</Label>
          <select
            id="tx-category"
            className={SELECT_CLASS}
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
            }}
          >
            <option value="">All categories</option>
            {(categories.data ?? []).map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="col-span-2 flex min-w-48 flex-1 flex-col gap-1.5">
          <Label htmlFor="tx-search">Merchant</Label>
          <Input
            id="tx-search"
            type="search"
            placeholder="Search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
            }}
          />
        </div>
      </form>
      <TransactionsTable
        key={JSON.stringify(filters)}
        filters={filters}
        empty={
          filtering ? (
            <EmptyState
              icon={ListFilter}
              title="Nothing matches these filters"
              headingLevel={3}
              action={
                <Button
                  variant="outline"
                  onClick={() => {
                    setMonth("");
                    setCardId("");
                    setCategory("");
                    setSearch("");
                  }}
                >
                  Clear filters
                </Button>
              }
            >
              Try another month, card or category, or clear the search.
            </EmptyState>
          ) : (
            <EmptyState
              icon={Receipt}
              title="No spending yet"
              headingLevel={3}
              action={
                <Button asChild>
                  <Link href="/spending">Add spending</Link>
                </Button>
              }
            >
              Every purchase you log shows up here, with what it earned. Add one by hand, set up a
              recurring bill, or import a CSV from your issuer.
            </EmptyState>
          )
        }
      />
    </div>
  );
}
