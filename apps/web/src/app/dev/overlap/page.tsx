import type { Metadata } from "next";
import { Suspense } from "react";

import { OverlapPrototypes } from "@/components/overlap-prototypes";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Overlap visual prototypes" };

export default function OverlapPrototypesPage() {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Overlap visual: pick one</h1>
        <p className="text-muted-foreground">
          Three ways to show how a card overlaps your wallet, drawn from the same real fit analysis.
          The fit page uses A for now.
        </p>
      </div>
      <Suspense fallback={<Skeleton className="h-64 w-full" />}>
        <OverlapPrototypes />
      </Suspense>
    </div>
  );
}
