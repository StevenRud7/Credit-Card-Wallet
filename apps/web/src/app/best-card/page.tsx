import type { Metadata } from "next";

import { BestCardLookup } from "@/components/best-card-lookup";

export const metadata: Metadata = { title: "Best card" };

export default function BestCardPage() {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Which card should I use?</h1>
        <p className="text-muted-foreground">
          Your cards ranked for a merchant or category, with the reasons.
        </p>
      </div>
      <BestCardLookup />
    </div>
  );
}
