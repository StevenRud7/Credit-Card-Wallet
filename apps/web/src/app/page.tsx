import { Suspense } from "react";

import { HealthStatus } from "@/components/health-status";
import { RewardsDashboard } from "@/components/rewards-dashboard";
import { Skeleton } from "@/components/ui/skeleton";

export default function DashboardPage() {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
        <p className="text-muted-foreground">
          What your cards earned, and what the best card in your wallet would have earned.
        </p>
      </div>
      {/* The period presets read today's date, so they render on the client. */}
      <Suspense fallback={<Skeleton className="h-64 w-full" />}>
        <RewardsDashboard />
      </Suspense>
      <div className="max-w-md">
        <HealthStatus />
      </div>
    </div>
  );
}
