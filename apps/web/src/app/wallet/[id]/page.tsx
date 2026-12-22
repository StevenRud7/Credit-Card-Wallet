import type { Metadata } from "next";
import { Suspense } from "react";

import { CardHub } from "@/components/card-hub";
import { LoadingBlock } from "@/components/ui/status-blocks";

export const metadata: Metadata = { title: "Your card" };

export default function CardHubPage() {
  return (
    // The card id and the tab (?tab=) are read on the client.
    <Suspense fallback={<LoadingBlock variant="panel" label="Loading your card" />}>
      <CardHub />
    </Suspense>
  );
}
