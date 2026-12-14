import type { Metadata } from "next";
import { Suspense } from "react";

import { BonusTrackerView } from "@/components/card-trackers";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Sign-up bonus" };

export default function SignupBonusPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <BonusTrackerView />
    </Suspense>
  );
}
