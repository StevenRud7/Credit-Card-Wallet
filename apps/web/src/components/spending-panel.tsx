"use client";

import { unwrap } from "@rp/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import {
  draftFromQuickAdd,
  QUICK_ADD_KEY,
  SpendingForm,
  type Draft,
  type QuickAdd,
} from "@/components/spending-form";
import { TransactionsTable } from "@/components/transactions-list";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api";
import { formatUsd } from "@/lib/format";

function QuickAddBar({ onPick }: { onPick: (q: QuickAdd) => void }) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: QUICK_ADD_KEY,
    queryFn: () => unwrap(api.GET("/api/v1/quick-add")),
  });
  const remove = useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE("/api/v1/quick-add/{preset_id}", { params: { path: { preset_id: id } } })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: QUICK_ADD_KEY });
    },
  });
  const presets = query.data?.presets ?? [];
  if (presets.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Quick-add buttons appear here: tick &quot;Also save as a quick-add button&quot;, and your
        frequent merchants are suggested automatically.
      </p>
    );
  }
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Quick-add">
      {presets.map((q) => (
        <li key={q.id ?? `s-${q.merchant_text}`} className="flex items-center">
          <Button
            variant={q.suggested ? "outline" : "secondary"}
            size="sm"
            onClick={() => {
              onPick(q);
            }}
            title={`${q.category.name}${q.card ? ` · ${q.card.name}` : ""}`}
          >
            {q.merchant_text}
            {q.default_amount_cents ? ` · ${formatUsd(q.default_amount_cents)}` : ""}
            {q.suggested ? <span className="sr-only"> (suggested)</span> : null}
          </Button>
          {q.id ? (
            <Button
              variant="ghost"
              size="sm"
              aria-label={`Remove quick-add ${q.merchant_text}`}
              onClick={() => {
                if (q.id) remove.mutate(q.id);
              }}
            >
              ×
            </Button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export function SpendingPanel() {
  // Remount the form with a new seed when a quick-add button is used.
  const [seed, setSeed] = useState<{ key: number; draft: Draft } | null>(null);
  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>
            <h2 className="text-base font-semibold">Add spending</h2>
          </CardTitle>
          <CardDescription>
            Date, amount, merchant and the card you used. The category fills in from the merchant;
            change it if your card coded it differently.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <QuickAddBar
            onPick={(q) => {
              setSeed((s) => ({ key: (s?.key ?? 0) + 1, draft: draftFromQuickAdd(q) }));
            }}
          />
          <SpendingForm key={seed?.key ?? 0} seed={seed?.draft} />
        </CardContent>
      </Card>
      <section aria-labelledby="recent" className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between">
          <h2 id="recent" className="text-lg font-semibold">
            Recent
          </h2>
          <Link href="/transactions" className="text-sm underline">
            All transactions
          </Link>
        </div>
        <TransactionsTable filters={{ limit: 10 }} />
      </section>
    </div>
  );
}
