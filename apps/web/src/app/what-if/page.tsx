import type { Metadata } from "next";
import { Suspense } from "react";

import { WhatIfView } from "@/components/what-if-view";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "What-if" };

export default function WhatIfPage() {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">What-if simulator</h1>
        <p className="text-muted-foreground">
          Add catalog cards or take cards out of your wallet. Yearly rewards, fees, overlap and net
          value update as you go.
        </p>
      </div>
      <Suspense fallback={<Skeleton className="h-64 w-full" />}>
        <WhatIfView />
      </Suspense>
    </div>
  );
}
