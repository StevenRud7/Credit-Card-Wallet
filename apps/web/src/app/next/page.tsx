import type { Metadata } from "next";
import { Suspense } from "react";

import { NextCardView } from "@/components/next-card-view";
import { PageHeader } from "@/components/ui/page-header";
import { LoadingBlock } from "@/components/ui/status-blocks";

export const metadata: Metadata = { title: "Next card" };

export default function NextCardPage() {
  return (
    <>
      <PageHeader
        title="Next card"
        description="Which card to get next, how any card would fit with yours, and the full catalog."
      />
      {/* The tab, card and member come from the URL, known only at request time. */}
      <Suspense fallback={<LoadingBlock variant="panel" label="Loading" />}>
        <NextCardView />
      </Suspense>
    </>
  );
}
