"use client";

import { useSearchParams } from "next/navigation";

import { CatalogCardsList } from "@/components/catalog-cards-list";
import { FitView } from "@/components/fit-view";
import { PlannerPanel } from "@/components/planner-panel";
import { LoadingBlock } from "@/components/ui/status-blocks";
import { UrlTabs, UrlTabsContent, UrlTabsList, UrlTabsTrigger } from "@/components/ui/url-tabs";
import { WhatIfView } from "@/components/what-if-view";
import { DEFAULT_NEXT_TAB, NEXT_TABS, parseNextQuery } from "@rp/shared/next-card";
import { useHydrated } from "@/lib/use-hydrated";

const LABELS: Record<(typeof NEXT_TABS)[number], string> = {
  recommended: "Recommended",
  compare: "Compare a card",
  "what-if": "What if",
  browse: "Browse",
};

/**
 * The Next card page's tabs (`?tab=`). A `?card=` or `?category=` link without a tab
 * opens Compare.
 */
export function NextCardView() {
  const params = useSearchParams();
  // This view hydrates late (it reads the URL); render the placeholder until hydrated so
  // cached query data can't change the first client render.
  const hydrated = useHydrated();
  if (!hydrated) return <LoadingBlock variant="panel" label="Loading" />;
  const query = parseNextQuery(params);
  const fallback = query.card || query.category ? "compare" : DEFAULT_NEXT_TAB;
  return (
    <UrlTabs values={NEXT_TABS} defaultValue={fallback} className="gap-8">
      <UrlTabsList className="grid h-auto! w-full grid-cols-2 gap-1 sm:inline-flex sm:w-fit">
        {NEXT_TABS.map((tab) => (
          <UrlTabsTrigger key={tab} value={tab} className="min-h-9 pointer-coarse:min-h-11">
            {LABELS[tab]}
          </UrlTabsTrigger>
        ))}
      </UrlTabsList>
      <UrlTabsContent value="recommended">
        <PlannerPanel />
      </UrlTabsContent>
      <UrlTabsContent value="compare">
        <FitView />
      </UrlTabsContent>
      <UrlTabsContent value="what-if">
        <WhatIfView />
      </UrlTabsContent>
      <UrlTabsContent value="browse">
        <CatalogCardsList />
      </UrlTabsContent>
    </UrlTabs>
  );
}
