import type { Metadata } from "next";
import { Suspense } from "react";

import { FitView } from "@/components/fit-view";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Card fit" };

export default function FitPage() {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">How would this card fit me?</h1>
        <p className="text-muted-foreground">
          What a card adds to the cards you already hold, on your own spending: overlap, gains by
          category, and the yearly value after its fee.
        </p>
      </div>
      <Suspense fallback={<Skeleton className="h-64 w-full" />}>
        <FitView />
      </Suspense>
    </div>
  );
}
