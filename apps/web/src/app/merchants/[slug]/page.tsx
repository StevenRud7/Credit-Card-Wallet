import type { Metadata } from "next";
import { Suspense } from "react";

import { MerchantView } from "@/components/merchant-view";
import { LoadingBlock } from "@/components/ui/status-blocks";

export const metadata: Metadata = { title: "Merchant" };

export default function MerchantPage() {
  return (
    <Suspense fallback={<LoadingBlock variant="panel" label="Loading the merchant" />}>
      <MerchantView />
    </Suspense>
  );
}
