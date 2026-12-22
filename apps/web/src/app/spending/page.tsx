import type { Metadata } from "next";
import { Suspense } from "react";

import { SpendingPanel } from "@/components/spending-panel";
import { LoadingBlock } from "@/components/ui/status-blocks";

export const metadata: Metadata = { title: "Spending" };

export default function SpendingPage() {
  return (
    // The tab (?tab=) and the form's default date (today) are read on the client.
    <Suspense fallback={<LoadingBlock variant="panel" label="Loading spending" />}>
      <SpendingPanel />
    </Suspense>
  );
}
