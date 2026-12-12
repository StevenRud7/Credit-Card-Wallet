import type { Metadata } from "next";
import { Suspense } from "react";

import { CardDetail } from "@/components/card-detail";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Card details" };

export default function CardDetailPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <CardDetail />
    </Suspense>
  );
}
