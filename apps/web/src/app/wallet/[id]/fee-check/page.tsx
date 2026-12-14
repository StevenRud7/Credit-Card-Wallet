import type { Metadata } from "next";
import { Suspense } from "react";

import { FeeCheckView } from "@/components/card-trackers";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Annual fee check" };

export default function FeeCheckPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <FeeCheckView />
    </Suspense>
  );
}
