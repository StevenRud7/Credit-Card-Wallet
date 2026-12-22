"use client";

import { unwrap } from "@rp/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import {
  draftFromQuickAdd,
  QUICK_ADD_KEY,
  SpendingForm,
  TX_KEY,
  type Draft,
  type QuickAdd,
} from "@/components/spending-form";
import { CsvImport } from "@/components/csv-import";
import { RecurringPanel } from "@/components/recurring-panel";
import { TransactionsPanel, TransactionsTable } from "@/components/transactions-list";
import { InlineNotice } from "@/components/ui/inline-notice";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { Section, SectionStack } from "@/components/ui/section";
import { LoadingBlock } from "@/components/ui/status-blocks";
import { UrlTabs, UrlTabsContent, UrlTabsList, UrlTabsTrigger } from "@/components/ui/url-tabs";
import { useWallet } from "@/components/wallet-panel";
import { api } from "@/lib/api";
import { formatUsd } from "@/lib/format";
import { useHydrated } from "@/lib/use-hydrated";
import { expectNoContent } from "@/lib/no-content";

function QuickAddBar({ onPick }: { onPick: (q: QuickAdd) => void }) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: QUICK_ADD_KEY,
    queryFn: () => unwrap(api.GET("/api/v1/quick-add")),
  });
  const remove = useMutation({
    mutationFn: (id: string) =>
      expectNoContent(
        api.DELETE("/api/v1/quick-add/{preset_id}", { params: { path: { preset_id: id } } }),
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: QUICK_ADD_KEY });
    },
  });
  const presets = query.data?.presets ?? [];
  if (presets.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Tip: tick &quot;Also save as a quick-add button&quot; below for one-tap logging next time.
        Merchants you use often are suggested here too.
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

const SPENDING_TABS = ["add", "history", "recurring", "import"] as const;

function AddTab() {
  // Remount the form with a new seed when a quick-add button is used.
  const [seed, setSeed] = useState<{ key: number; draft: Draft } | null>(null);
  const wallet = useWallet();
  const count = useQuery({
    queryKey: [...TX_KEY, "count"],
    queryFn: () => unwrap(api.GET("/api/v1/transactions", { params: { query: { limit: 1 } } })),
  });
  const noCards = wallet.data?.cards.length === 0;
  return (
    <SectionStack className="max-w-3xl">
      {noCards ? (
        <InlineNotice
          tone="info"
          title="Add your cards first"
          action={
            <Button asChild variant="outline" size="sm">
              <Link href="/wallet?add=1">Add a card</Link>
            </Button>
          }
        >
          Then pick the card you used for each purchase, so we can tell what it earned and what
          another card would have.
        </InlineNotice>
      ) : null}
      <Section
        title="Log a purchase"
        description="Date, amount, merchant and the card you used. The category fills in from the merchant; change it if your card coded it differently."
        card
      >
        <div className="flex flex-col gap-5">
          <QuickAddBar
            onPick={(q) => {
              setSeed((s) => ({ key: (s?.key ?? 0) + 1, draft: draftFromQuickAdd(q) }));
            }}
          />
          <SpendingForm key={seed?.key ?? 0} seed={seed?.draft} />
        </div>
      </Section>
      {(count.data?.total_count ?? 0) > 0 ? (
        <Section
          title="Recent"
          actions={
            <Button asChild variant="ghost" size="sm">
              <Link href="/spending?tab=history">
                All spending <ArrowRight aria-hidden />
              </Link>
            </Button>
          }
        >
          <TransactionsTable filters={{ limit: 5 }} />
        </Section>
      ) : null}
    </SectionStack>
  );
}

export function SpendingPanel() {
  const hydrated = useHydrated();
  return (
    <>
      <PageHeader
        title="Spending"
        description="Log what you spend so we can show what each purchase earned and which card would have earned more. No bank connections."
      />
      {hydrated ? (
        <UrlTabs values={SPENDING_TABS} defaultValue="add" className="gap-6">
          <UrlTabsList aria-label="Spending" className="max-w-full justify-start overflow-x-auto">
            <UrlTabsTrigger value="add" className="flex-none">
              Add
            </UrlTabsTrigger>
            <UrlTabsTrigger value="history" className="flex-none">
              History
            </UrlTabsTrigger>
            <UrlTabsTrigger value="recurring" className="flex-none">
              Recurring
            </UrlTabsTrigger>
            <UrlTabsTrigger value="import" className="flex-none">
              Import
            </UrlTabsTrigger>
          </UrlTabsList>
          <UrlTabsContent value="add">
            <AddTab />
          </UrlTabsContent>
          <UrlTabsContent value="history">
            <Section
              title="History"
              description="Everything you've logged, newest first. Edit, delete, or report how a purchase coded."
            >
              <TransactionsPanel />
            </Section>
          </UrlTabsContent>
          <UrlTabsContent value="recurring">
            <RecurringPanel />
          </UrlTabsContent>
          <UrlTabsContent value="import">
            <Section
              title="Import a CSV"
              description="Bring in a statement export from your card issuer, check it, then import. You can undo an import later."
            >
              <CsvImport />
            </Section>
          </UrlTabsContent>
        </UrlTabs>
      ) : (
        <LoadingBlock variant="panel" label="Loading spending" />
      )}
    </>
  );
}
