import type { Metadata } from "next";
import { Suspense } from "react";

import { CardCreditsView } from "@/components/card-trackers";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Card credits" };

export default function CardCreditsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <CardCreditsView />
    </Suspense>
  );
}
