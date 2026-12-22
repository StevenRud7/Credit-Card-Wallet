import { Suspense } from "react";

import { RewardsDashboard } from "@/components/rewards-dashboard";
import { LoadingBlock } from "@/components/ui/status-blocks";

export default function OverviewPage() {
  return (
    // The period presets read today's date, so the overview renders on the client.
    <Suspense fallback={<LoadingBlock variant="tiles" rows={4} label="Loading your overview" />}>
      <RewardsDashboard />
    </Suspense>
  );
}
