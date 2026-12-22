import type { Metadata } from "next";
import { Suspense } from "react";

import { LoadingBlock } from "@/components/ui/status-blocks";
import { WalletPanel } from "@/components/wallet-panel";

export const metadata: Metadata = { title: "My cards" };

export default function WalletPage() {
  return (
    // The tab (?tab=) and ?add=<slug> (from a card's catalog page) are read on the client.
    <Suspense fallback={<LoadingBlock variant="panel" label="Loading your cards" />}>
      <WalletPanel />
    </Suspense>
  );
}
