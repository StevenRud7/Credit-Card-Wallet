"use client";

import { unwrap, type components } from "@rp/api-client";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useId, useState, type ReactNode } from "react";

import { SELECT_CLASS } from "@/components/spending-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { errorMessage, useMe } from "@/lib/auth";
import { formatDate } from "@rp/shared/format";
import { MODERATOR_NOTE_MAX, reviewText, statusLabel } from "@rp/shared/reports";

type MerchantReport = components["schemas"]["AdminMerchantReport"];
type DataReport = components["schemas"]["AdminDataReport"];
type StatusFilter = "open" | "accepted" | "rejected" | "all";

const ADMIN_KEY = ["admin"] as const;

export const ADMIN_SECTIONS = [
  { href: "/admin/merchant-reports", label: "Merchant reports" },
  { href: "/admin/data-reports", label: "Data reports" },
  { href: "/admin/card-data", label: "Card data status" },
] as const;

/** Admin pages render only for admins. The API enforces this anyway (404 for others). */
export function AdminGate({ title, children }: { title: string; children: ReactNode }) {
  const me = useMe();
  if (me.isPending) return <Skeleton className="h-64 w-full" />;
  if (!me.data?.is_admin) {
    return <p className="text-sm text-muted-foreground">This page could not be found.</p>;
  }
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <nav aria-label="Admin" className="flex flex-wrap gap-4 text-sm">
          {ADMIN_SECTIONS.map((s) => (
            <Link key={s.href} href={s.href} className="underline">
              {s.label}
            </Link>
          ))}
        </nav>
      </div>
      {children}
    </div>
  );
}

function StatusSelect({
  value,
  onChange,
  kind,
}: {
  value: StatusFilter;
  onChange: (v: StatusFilter) => void;
  kind: "merchant" | "data";
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>Status</Label>
      <select
        id={id}
        value={value}
        className={SELECT_CLASS}
        onChange={(e) => {
          onChange(e.target.value as StatusFilter);
        }}
      >
        <option value="open">Open</option>
        <option value="accepted">{statusLabel(kind, "accepted")}</option>
        <option value="rejected">{statusLabel(kind, "rejected")}</option>
        <option value="all">All</option>
      </select>
    </div>
  );
}

/** A note field plus action buttons for one open report. */
function ModerationActions({
  label,
  actions,
  pending,
  error,
}: {
  label: string;
  actions: { text: string; variant?: "outline" | "destructive"; run: (note: string) => void }[];
  pending: boolean;
  error: unknown;
}) {
  const id = useId();
  const [note, setNote] = useState("");
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>Note for {label} (optional)</Label>
      <Input
        id={id}
        value={note}
        maxLength={MODERATOR_NOTE_MAX}
        onChange={(e) => {
          setNote(e.target.value);
        }}
      />
      <div className="flex flex-wrap gap-2">
        {actions.map((a) => (
          <Button
            key={a.text}
            size="sm"
            variant={a.variant}
            disabled={pending}
            onClick={() => {
              a.run(note);
            }}
          >
            {a.text}
          </Button>
        ))}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(error)}
        </p>
      ) : null}
    </div>
  );
}

function orNullNote(note: string): string | null {
  return note.trim() === "" ? null : note.trim();
}

function MerchantReportItem({ report }: { report: MerchantReport }) {
  const queryClient = useQueryClient();
  const [scope, setScope] = useState<"card" | "network">("card");
  const scopeId = useId();
  const done = async () => {
    await queryClient.invalidateQueries({ queryKey: ADMIN_KEY });
  };
  const accept = useMutation({
    mutationFn: (note: string) =>
      unwrap(
        api.POST("/api/v1/admin/merchant-reports/{report_id}/accept", {
          params: { path: { report_id: report.id } },
          body: { note: orNullNote(note), scope, apply_to_similar: true },
        }),
      ),
    onSuccess: done,
  });
  const reject = useMutation({
    mutationFn: (note: string) =>
      unwrap(
        api.POST("/api/v1/admin/merchant-reports/{report_id}/reject", {
          params: { path: { report_id: report.id } },
          body: { note: orNullNote(note), apply_to_similar: false },
        }),
      ),
    onSuccess: done,
  });
  const title = `${report.merchant.name} on ${report.card.name}`;
  return (
    <li className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/merchants/${report.merchant.slug}`} className="font-medium underline">
          {report.merchant.name}
        </Link>
        <span>on</span>
        <Link href={`/cards/${report.card.slug}`} className="font-medium underline">
          {report.card.name}
        </Link>
        {report.surfaced ? <Badge>Reached threshold</Badge> : null}
        <Badge variant="outline">{statusLabel("merchant", report.status)}</Badge>
      </div>
      <p>
        Reported as <strong>{report.observed_category?.name ?? "unknown"}</strong>
        {report.observed_multiplier ? ` at ${report.observed_multiplier}x` : ""}; we list{" "}
        {report.merchant_default_category.name}
        {report.confirmed_category
          ? ` (confirmed on this card: ${report.confirmed_category.name})`
          : ""}
        .
      </p>
      <p className="text-muted-foreground">
        {report.similar_open_reports === 1
          ? "1 open report like this"
          : `${report.similar_open_reports} open reports like this`}{" "}
        · filed {formatDate(report.created_at.slice(0, 10))}
        {report.occurred_on ? ` · purchase ${formatDate(report.occurred_on)}` : ""}
      </p>
      {report.note ? (
        <p className="rounded bg-muted px-2 py-1 whitespace-pre-wrap">{report.note}</p>
      ) : null}
      {report.moderator_notes ? (
        <p className="text-muted-foreground">Moderator note: {report.moderator_notes}</p>
      ) : null}
      {report.status === "open" ? (
        <>
          <div className="flex flex-col gap-1.5 sm:max-w-xs">
            <Label htmlFor={scopeId}>Apply to</Label>
            <select
              id={scopeId}
              value={scope}
              className={SELECT_CLASS}
              onChange={(e) => {
                setScope(e.target.value === "network" ? "network" : "card");
              }}
            >
              <option value="card">This card only</option>
              <option value="network">Every {report.network.name} card</option>
            </select>
          </div>
          <ModerationActions
            label={title}
            pending={accept.isPending || reject.isPending}
            error={accept.error ?? reject.error}
            actions={[
              {
                text: "Accept (and similar)",
                run: (n) => {
                  accept.mutate(n);
                },
              },
              {
                text: "Reject",
                variant: "outline",
                run: (n) => {
                  reject.mutate(n);
                },
              },
            ]}
          />
        </>
      ) : null}
    </li>
  );
}

export function MerchantReportsAdmin() {
  const [status, setStatus] = useState<StatusFilter>("open");
  const [surfacedOnly, setSurfacedOnly] = useState(false);
  const surfacedId = useId();
  const reports = useQuery({
    queryKey: [...ADMIN_KEY, "merchant-reports", status, surfacedOnly],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/admin/merchant-reports", {
          params: { query: { status, surfaced_only: surfacedOnly, limit: 100 } },
        }),
      ),
    placeholderData: keepPreviousData,
  });
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-4">
        <StatusSelect value={status} onChange={setStatus} kind="merchant" />
        <div className="flex items-center gap-2 pb-2 text-sm">
          <input
            id={surfacedId}
            type="checkbox"
            checked={surfacedOnly}
            onChange={(e) => {
              setSurfacedOnly(e.target.checked);
            }}
          />
          <Label htmlFor={surfacedId}>Only groups that reached the threshold</Label>
        </div>
      </div>
      {reports.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : reports.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(reports.error)}
        </p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {reports.data.total} report{reports.data.total === 1 ? "" : "s"}. Groups with{" "}
            {reports.data.threshold}+ open reports from different people are listed first.
          </p>
          <ul className="flex flex-col gap-3">
            {reports.data.reports.map((r) => (
              <MerchantReportItem key={r.id} report={r} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function DataReportItem({ report }: { report: DataReport }) {
  const queryClient = useQueryClient();
  const close = useMutation({
    mutationFn: ({ resolve, note }: { resolve: boolean; note: string }) =>
      resolve
        ? unwrap(
            api.POST("/api/v1/admin/data-reports/{report_id}/resolve", {
              params: { path: { report_id: report.id } },
              body: { note: orNullNote(note) },
            }),
          )
        : unwrap(
            api.POST("/api/v1/admin/data-reports/{report_id}/dismiss", {
              params: { path: { report_id: report.id } },
              body: { note: orNullNote(note) },
            }),
          ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ADMIN_KEY });
    },
  });
  const href =
    report.entity_type === "card"
      ? `/cards/${report.entity.slug}`
      : `/merchants/${report.entity.slug}`;
  return (
    <li className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary">{report.entity_type === "card" ? "Card" : "Merchant"}</Badge>
        <Link href={href} className="font-medium underline">
          {report.entity.name}
        </Link>
        {report.field ? <span className="text-muted-foreground">· {report.field}</span> : null}
        <Badge variant="outline">{statusLabel("data", report.status)}</Badge>
      </div>
      <p className="whitespace-pre-wrap">{report.message}</p>
      {report.suggested_value ? (
        <p>
          Suggested: <span className="font-medium">{report.suggested_value}</span>
        </p>
      ) : null}
      {report.source_url ? (
        <p className="break-all">
          Source:{" "}
          <a href={report.source_url} rel="noopener noreferrer nofollow" className="underline">
            {report.source_url}
          </a>{" "}
          <span className="text-muted-foreground">(user-supplied link)</span>
        </p>
      ) : null}
      <p className="text-muted-foreground">Filed {formatDate(report.created_at.slice(0, 10))}</p>
      {report.moderator_notes ? (
        <p className="text-muted-foreground">Moderator note: {report.moderator_notes}</p>
      ) : null}
      {report.status === "open" ? (
        <ModerationActions
          label={report.entity.name}
          pending={close.isPending}
          error={close.error}
          actions={[
            {
              text: "Resolve",
              run: (note) => {
                close.mutate({ resolve: true, note });
              },
            },
            {
              text: "Dismiss",
              variant: "outline",
              run: (note) => {
                close.mutate({ resolve: false, note });
              },
            },
          ]}
        />
      ) : null}
    </li>
  );
}

export function DataReportsAdmin() {
  const [status, setStatus] = useState<StatusFilter>("open");
  const reports = useQuery({
    queryKey: [...ADMIN_KEY, "data-reports", status],
    queryFn: () =>
      unwrap(api.GET("/api/v1/admin/data-reports", { params: { query: { status, limit: 100 } } })),
    placeholderData: keepPreviousData,
  });
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Fix card data in the card-data YAML files with the carddata CLI, then resolve the report
        here.
      </p>
      <div className="flex flex-wrap items-end gap-4">
        <StatusSelect value={status} onChange={setStatus} kind="data" />
      </div>
      {reports.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : reports.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(reports.error)}
        </p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {reports.data.total} report{reports.data.total === 1 ? "" : "s"}
          </p>
          <ul className="flex flex-col gap-3">
            {reports.data.reports.map((r) => (
              <DataReportItem key={r.id} report={r} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

export function CardDataStatusAdmin() {
  const status = useQuery({
    queryKey: [...ADMIN_KEY, "card-data-status"],
    queryFn: () => unwrap(api.GET("/api/v1/admin/card-data-status")),
  });
  if (status.isPending) return <Skeleton className="h-64 w-full" />;
  if (status.isError) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {errorMessage(status.error)}
      </p>
    );
  }
  const data = status.data;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">{data.note}</p>
      <p className="text-sm">
        {data.stale_count === 0
          ? "Every verified card is up to date."
          : `${data.stale_count} verified card${data.stale_count === 1 ? " is" : "s are"} due for re-verification.`}{" "}
        Top-priority cards are re-verified weekly, others monthly.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Card data review status as of {data.as_of}</caption>
          <thead className="text-muted-foreground">
            <tr>
              <th scope="col" className="py-2 pr-4 font-medium">
                Card
              </th>
              <th scope="col" className="py-2 pr-4 font-medium">
                Status
              </th>
              <th scope="col" className="py-2 pr-4 font-medium">
                Priority
              </th>
              <th scope="col" className="py-2 pr-4 font-medium">
                Last verified
              </th>
              <th scope="col" className="py-2 pr-4 font-medium">
                Review
              </th>
              <th scope="col" className="py-2 font-medium">
                Open reports
              </th>
            </tr>
          </thead>
          <tbody>
            {data.cards.map((c) => (
              <tr key={c.slug} className="border-t">
                <td className="py-2 pr-4">
                  <span className="font-medium">{c.name}</span>
                  <span className="block text-xs text-muted-foreground">{c.issuer}</span>
                </td>
                <td className="py-2 pr-4">{c.data_status.replace("_", " ")}</td>
                <td className="py-2 pr-4">{c.priority === "top" ? "Top (weekly)" : "Monthly"}</td>
                <td className="py-2 pr-4 tabular-nums">
                  {c.last_verified_on ? formatDate(c.last_verified_on) : "—"}
                </td>
                <td className={`py-2 pr-4 ${c.stale ? "font-medium text-destructive" : ""}`}>
                  {reviewText(c, formatDate)}
                </td>
                <td className="py-2 tabular-nums">{c.open_data_reports}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
