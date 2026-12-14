import type { Metadata } from "next";

import { HouseholdPanel } from "@/components/household-panel";

export const metadata: Metadata = { title: "Household" };

export default function HouseholdPage() {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Household</h1>
        <p className="text-muted-foreground">
          Each member has their own cards, new-card count and plan. Points pool across members only
          where the issuer allows it.
        </p>
      </div>
      <HouseholdPanel />
    </div>
  );
}
