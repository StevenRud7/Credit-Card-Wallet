import type { Metadata } from "next";
import { Suspense } from "react";

import { PlannerPanel } from "@/components/planner-panel";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Planner" };

export default function PlannerPage() {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Next-card planner</h1>
        <p className="text-muted-foreground">
          Which card to get and when, over the next 12 or 24 months: issuer rules, your loan plans,
          spacing between applications, and whether each sign-up bonus fits your usual spending.
        </p>
      </div>
      {/* The member comes from the URL, which is only known at request time. */}
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <PlannerPanel />
      </Suspense>
    </div>
  );
}
