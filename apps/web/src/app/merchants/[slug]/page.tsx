import type { Metadata } from "next";
import { Suspense } from "react";

import { MerchantView } from "@/components/merchant-view";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Merchant" };

export default function MerchantPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <MerchantView />
    </Suspense>
  );
}
