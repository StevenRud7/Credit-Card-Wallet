import type { Metadata } from "next";
import { Suspense } from "react";

import { SpendingPanel } from "@/components/spending-panel";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Add spending" };

export default function SpendingPage() {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Spending</h1>
        <p className="text-muted-foreground">
          Log what you spend by hand. No bank connections: only the date, amount, merchant and which
          card you used.
        </p>
      </div>
      {/* The form defaults to today's date, which is only known at request time. */}
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <SpendingPanel />
      </Suspense>
    </div>
  );
}
