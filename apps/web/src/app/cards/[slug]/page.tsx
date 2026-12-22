import type { Metadata } from "next";
import { Suspense } from "react";

import { CardDetail } from "@/components/card-detail";
import { LoadingBlock } from "@/components/ui/status-blocks";

export const metadata: Metadata = { title: "Card details" };

export default function CardDetailPage() {
  return (
    <Suspense fallback={<LoadingBlock variant="panel" label="Loading the card" />}>
      <CardDetail />
    </Suspense>
  );
}
