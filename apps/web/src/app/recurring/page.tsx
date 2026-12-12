import type { Metadata } from "next";
import { Suspense } from "react";

import { RecurringPanel } from "@/components/recurring-panel";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Recurring bills" };

export default function RecurringPage() {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Recurring bills</h1>
        <p className="text-muted-foreground">
          Subscriptions and bills that log themselves, and a nudge when one sits on a card that
          earns only its base rate.
        </p>
      </div>
      {/* The form defaults to today's date, which is only known at request time. */}
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <RecurringPanel />
      </Suspense>
    </div>
  );
}
