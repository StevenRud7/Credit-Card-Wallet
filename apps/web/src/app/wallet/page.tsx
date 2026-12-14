import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { WalletPanel } from "@/components/wallet-panel";

export const metadata: Metadata = { title: "Wallet" };

export default function WalletPage() {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Wallet</h1>
        <p className="text-muted-foreground">
          The cards you hold. No bank logins and no card numbers: just the product, when you opened
          it, and an optional nickname.
        </p>
        <Link href="/wallet/credits" className="text-sm underline">
          Credits about to reset
        </Link>
      </div>
      {/* ?add=<slug> (from a card's detail page) is read on the client. */}
      <Suspense fallback={<Skeleton className="h-64 w-full" />}>
        <WalletPanel />
      </Suspense>
    </div>
  );
}
