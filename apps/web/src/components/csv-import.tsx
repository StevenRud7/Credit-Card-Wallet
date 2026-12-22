"use client";

import { unwrap, type components } from "@rp/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState, type ChangeEvent } from "react";

import { CREDITS_KEY } from "@/components/card-trackers";
import { SELECT_CLASS, TX_KEY } from "@/components/spending-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/auth";
import {
  FIELD_LABEL,
  MAX_FILE_BYTES,
  MAX_ROWS,
  buildRows,
  guessMapping,
  numberColumns,
  parseCsv,
  sensitiveColumns,
  type DraftRow,
  type Field,
  type Mapping,
} from "@/lib/csv-import";
import { formatDate, formatUsd } from "@rp/shared/format";

type ImportRowIn = components["schemas"]["ImportRowIn"];
type Preview = components["schemas"]["ImportPreviewResponse"];
type PreviewRow = components["schemas"]["ImportRowOut"];

const BATCHES_KEY = ["imports", "batches"] as const;
const FIELDS: Field[] = ["date", "amount", "description", "category", "card", "kind", "note"];

interface Parsed {
  fileName: string;
  header: string[];
  body: string[][];
  refused: Set<number>;
  mapping: Mapping;
}

function useInvalidateSpending() {
  const queryClient = useQueryClient();
  return async () => {
    await queryClient.invalidateQueries({ queryKey: TX_KEY });
    await queryClient.invalidateQueries({ queryKey: BATCHES_KEY });
    await queryClient.invalidateQueries({ queryKey: ["rewards"] });
    await queryClient.invalidateQueries({ queryKey: CREDITS_KEY });
  };
}

function toApi(row: DraftRow): ImportRowIn {
  return {
    occurred_on: row.occurred_on ?? "",
    amount_cents: row.amount_cents ?? 0,
    merchant_text: row.merchant_text,
    category: row.category,
    user_card_id: row.user_card_id,
    note: row.note,
  };
}

/** The API rows for these draft indexes. */
function pick(rows: DraftRow[], indexes: number[]): ImportRowIn[] {
  return indexes.flatMap((i) => {
    const row = rows[i];
    return row ? [toApi(row)] : [];
  });
}

function Batches() {
  const invalidate = useInvalidateSpending();
  const batches = useQuery({
    queryKey: BATCHES_KEY,
    queryFn: () => unwrap(api.GET("/api/v1/transactions/import/batches")),
  });
  const undo = useMutation({
    mutationFn: (batchId: string) =>
      unwrap(
        api.DELETE("/api/v1/transactions/import/batches/{batch_id}", {
          params: { path: { batch_id: batchId } },
        }),
      ),
    onSuccess: invalidate,
  });
  const list = batches.data?.batches ?? [];
  if (list.length === 0) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Recent imports</CardTitle>
        <CardDescription>Undo removes every transaction an import added.</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col divide-y text-sm">
          {list.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>
                {b.source_label ?? "Import"} · {formatDate(b.created_at.slice(0, 10))} ·{" "}
                {b.remaining_count} of {b.row_count} still in your transactions
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={undo.isPending || b.remaining_count === 0}
                onClick={() => {
                  undo.mutate(b.id);
                }}
              >
                Undo
              </Button>
            </li>
          ))}
        </ul>
        {undo.error ? (
          <p role="alert" className="text-sm text-destructive">
            {errorMessage(undo.error)}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function StatusCell({ draft, result }: { draft: DraftRow; result: PreviewRow | undefined }) {
  if (draft.problems.length > 0) {
    return <span className="text-destructive">{draft.problems.join(". ")}</span>;
  }
  if (!result) return <span className="text-muted-foreground">Not checked</span>;
  return (
    <span className="flex flex-col gap-1">
      {result.errors.map((e) => (
        <span key={e} className="text-destructive">
          {e}
        </span>
      ))}
      {result.duplicate === "existing" ? (
        <Badge variant="outline">Likely already logged</Badge>
      ) : null}
      {result.duplicate === "in_file" ? (
        <Badge variant="outline">Repeats an earlier row</Badge>
      ) : null}
      {result.errors.length === 0 && !result.duplicate ? (
        <span className="text-muted-foreground">Ready</span>
      ) : null}
    </span>
  );
}

export function CsvImport() {
  const invalidate = useInvalidateSpending();
  const wallet = useQuery({
    queryKey: ["wallet", "cards"],
    queryFn: () => unwrap(api.GET("/api/v1/wallet/cards")),
  });
  const categories = useQuery({
    queryKey: ["catalog", "categories"],
    queryFn: () => unwrap(api.GET("/api/v1/catalog/categories")),
    staleTime: 10 * 60_000,
  });
  const cards = (wallet.data?.cards ?? []).map((c) => ({
    id: c.id,
    name: c.card.name,
    nickname: c.nickname,
  }));

  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [purchasesNegative, setPurchasesNegative] = useState(false);
  const [defaultCard, setDefaultCard] = useState("");
  const [drafts, setDrafts] = useState<DraftRow[]>([]);
  // Draft index -> preview result, for the rows last sent; null once rows change.
  const [results, setResults] = useState<Map<number, PreviewRow> | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const preview = useMutation({
    mutationFn: (rows: ImportRowIn[]) =>
      unwrap(api.POST("/api/v1/transactions/import/preview", { body: { rows } })),
  });
  const commit = useMutation({
    mutationFn: (body: { rows: ImportRowIn[]; source_label: string | null }) =>
      unwrap(api.POST("/api/v1/transactions/import", { body })),
    onSuccess: async (batch) => {
      setDone(`Imported ${String(batch.row_count)} transactions.`);
      setParsed(null);
      setDrafts([]);
      setResults(null);
      await invalidate();
    },
  });

  const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
    setFileError(null);
    setDone(null);
    setDrafts([]);
    setResults(null);
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      setFileError("That file is over 1 MB. Export a shorter date range.");
      return;
    }
    const rows = parseCsv(await file.text());
    const [header, ...body] = rows;
    if (!header || body.length === 0) {
      setFileError("No rows found. The first line should be the column names.");
      return;
    }
    if (body.length > MAX_ROWS) {
      setFileError(
        `That file has ${String(body.length)} rows; import at most ${String(MAX_ROWS)} at a time.`,
      );
      return;
    }
    const sensitive = sensitiveColumns(header);
    const first = guessMapping(header, sensitive);
    const refused = new Set([...sensitive, ...numberColumns(body, first)]);
    const mapping = guessMapping(header, refused);
    setParsed({ fileName: file.name.slice(0, 100), header, body, refused, mapping });
  };

  const setMapping = (field: Field, column: number) => {
    if (!parsed) return;
    setParsed({ ...parsed, mapping: { ...parsed.mapping, [field]: column } });
    setDrafts([]);
    setResults(null);
  };

  const sentIndexes = (rows: DraftRow[]) =>
    rows.flatMap((r, i) => (r.include && r.problems.length === 0 ? [i] : []));

  const runPreview = (rows: DraftRow[], first: boolean) => {
    const indexes = sentIndexes(rows);
    if (indexes.length === 0) {
      setResults(new Map());
      return;
    }
    preview.mutate(pick(rows, indexes), {
      onSuccess: (data: Preview) => {
        const map = new Map<number, PreviewRow>();
        data.rows.forEach((r) => {
          const draftIndex = indexes[r.index];
          if (draftIndex !== undefined) map.set(draftIndex, r);
        });
        // Uncheck likely duplicates by default; you can tick them back.
        const next = rows.map((d, i) =>
          map.get(i)?.duplicate && first ? { ...d, include: false } : d,
        );
        setDrafts(next);
        setResults(map);
      },
    });
  };

  const build = () => {
    if (!parsed) return;
    const rows = buildRows(parsed.body, {
      mapping: parsed.mapping,
      refused: parsed.refused,
      purchasesNegative,
      cards,
      defaultCardId: defaultCard || null,
    });
    setDrafts(rows);
    setResults(null);
    runPreview(rows, true);
  };

  const update = (index: number, change: Partial<DraftRow>) => {
    setDrafts((rows) => rows.map((r, i) => (i === index ? { ...r, ...change } : r)));
    if (change.category !== undefined || change.user_card_id !== undefined) setResults(null);
  };

  const checked = results !== null;
  const toImport = sentIndexes(drafts);
  const blocking = toImport.some((i) => (results?.get(i)?.errors.length ?? 0) > 0);
  const missingHeader = parsed && (parsed.mapping.date < 0 || parsed.mapping.amount < 0);

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>1. Choose a CSV file</CardTitle>
          <CardDescription>
            Export transactions from your card issuer&apos;s website. The file is read in your
            browser and never uploaded: only the date, amount, merchant, category, card and note of
            each row are sent. Card and account number columns are ignored, and anything that looks
            like a card number is removed from descriptions.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <Label htmlFor="csv-file">CSV file (up to 1 MB, {MAX_ROWS} rows)</Label>
          <Input
            id="csv-file"
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => {
              void onFile(e);
            }}
          />
          {fileError ? (
            <p role="alert" className="text-sm text-destructive">
              {fileError}
            </p>
          ) : null}
          {done ? (
            <p role="status" className="text-sm">
              {done}{" "}
              <Link href="/spending?tab=history" className="underline">
                See them in History
              </Link>
              .
            </p>
          ) : null}
        </CardContent>
      </Card>

      {parsed ? (
        <Card>
          <CardHeader>
            <CardTitle>2. Match the columns</CardTitle>
            <CardDescription>
              {parsed.body.length} rows in {parsed.fileName}. Card payments are skipped.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {parsed.refused.size > 0 ? (
              <p role="status" className="rounded-md border border-warning p-3 text-sm">
                Ignored because they may hold card or account numbers:{" "}
                {[...parsed.refused].map((i) => parsed.header[i] ?? "").join(", ")}.
              </p>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {FIELDS.map((field) => (
                <div key={field} className="flex flex-col gap-1.5">
                  <Label htmlFor={`map-${field}`}>{FIELD_LABEL[field]}</Label>
                  <select
                    id={`map-${field}`}
                    className={SELECT_CLASS}
                    value={parsed.mapping[field]}
                    onChange={(e) => {
                      setMapping(field, Number(e.target.value));
                    }}
                  >
                    <option value={-1}>Not in the file</option>
                    {parsed.header.map((h, i) =>
                      parsed.refused.has(i) ? null : (
                        <option key={`${h}-${String(i)}`} value={i}>
                          {h || `Column ${String(i + 1)}`}
                        </option>
                      ),
                    )}
                  </select>
                </div>
              ))}
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="default-card">Card for rows without one</Label>
                <select
                  id="default-card"
                  className={SELECT_CLASS}
                  value={defaultCard}
                  onChange={(e) => {
                    setDefaultCard(e.target.value);
                  }}
                >
                  <option value="">Unknown card</option>
                  {cards.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nickname ?? c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={purchasesNegative}
                onChange={(e) => {
                  setPurchasesNegative(e.target.checked);
                }}
              />
              Purchases are negative numbers in this file (refunds positive)
            </label>
            <div>
              <Button disabled={Boolean(missingHeader) || preview.isPending} onClick={build}>
                Preview
              </Button>
              {missingHeader ? (
                <p className="mt-2 text-sm text-destructive">Pick the date and amount columns.</p>
              ) : null}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {drafts.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>3. Check and import</CardTitle>
            <CardDescription>
              Fix categories and cards, untick rows you don&apos;t want, then import. Likely
              duplicates start unticked.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="text-left text-muted-foreground">
                  <tr>
                    <th scope="col" className="p-2">
                      Import
                    </th>
                    <th scope="col" className="p-2">
                      Date
                    </th>
                    <th scope="col" className="p-2">
                      Merchant
                    </th>
                    <th scope="col" className="p-2 text-right">
                      Amount
                    </th>
                    <th scope="col" className="p-2">
                      Category
                    </th>
                    <th scope="col" className="p-2">
                      Card
                    </th>
                    <th scope="col" className="p-2">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {drafts.map((d, i) => {
                    const result = results?.get(i);
                    const amount = d.amount_cents ?? 0;
                    return (
                      <tr key={d.line} className={d.include ? "" : "opacity-60"}>
                        <td className="p-2">
                          <input
                            type="checkbox"
                            aria-label={`Import line ${String(d.line)}`}
                            checked={d.include}
                            disabled={d.problems.length > 0}
                            onChange={(e) => {
                              update(i, { include: e.target.checked });
                            }}
                          />
                        </td>
                        <td className="p-2 whitespace-nowrap">
                          {d.occurred_on ? formatDate(d.occurred_on) : "?"}
                        </td>
                        <td className="p-2">{result?.merchant_text ?? d.merchant_text}</td>
                        <td className="p-2 text-right tabular-nums whitespace-nowrap">
                          {amount < 0 ? `Refund ${formatUsd(-amount)}` : formatUsd(amount)}
                        </td>
                        <td className="p-2">
                          <select
                            aria-label={`Category for line ${String(d.line)}`}
                            className={SELECT_CLASS}
                            value={result?.category?.slug ?? d.category ?? ""}
                            onChange={(e) => {
                              update(i, { category: e.target.value || null });
                            }}
                          >
                            <option value="">From the merchant</option>
                            {d.category && !result?.category ? (
                              <option value={d.category}>{d.category} (from file)</option>
                            ) : null}
                            {(categories.data ?? []).map((c) => (
                              <option key={c.slug} value={c.slug}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2">
                          <select
                            aria-label={`Card for line ${String(d.line)}`}
                            className={SELECT_CLASS}
                            value={d.user_card_id ?? ""}
                            onChange={(e) => {
                              update(i, { user_card_id: e.target.value || null });
                            }}
                          >
                            <option value="">Unknown card</option>
                            {cards.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.nickname ?? c.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2">
                          <StatusCell draft={d} result={result} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {preview.error ? (
              <p role="alert" className="text-sm text-destructive">
                {errorMessage(preview.error)}
              </p>
            ) : null}
            {commit.error ? (
              <p role="alert" className="text-sm text-destructive">
                {errorMessage(commit.error)}
              </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                disabled={preview.isPending}
                onClick={() => {
                  runPreview(drafts, false);
                }}
              >
                Check again
              </Button>
              <Button
                disabled={!checked || blocking || toImport.length === 0 || commit.isPending}
                onClick={() => {
                  commit.mutate({
                    rows: pick(drafts, toImport),
                    source_label: parsed?.fileName ?? null,
                  });
                }}
              >
                Import {toImport.length} rows
              </Button>
              {!checked ? (
                <span className="text-sm text-muted-foreground">Check your changes first.</span>
              ) : blocking ? (
                <span className="text-sm text-destructive">
                  Fix or untick the rows with errors.
                </span>
              ) : null}
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Batches />
    </div>
  );
}
