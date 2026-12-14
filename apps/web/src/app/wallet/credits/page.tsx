import type { Metadata } from "next";

import { CreditsOverview } from "@/components/card-trackers";

export const metadata: Metadata = { title: "Credits tracker" };

export default function CreditsOverviewPage() {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Credits tracker</h1>
        <p className="text-muted-foreground">
          Statement credits on your open cards, soonest reset first. Unused credits count as missed
          value once their period ends.
        </p>
      </div>
      <CreditsOverview />
    </div>
  );
}
