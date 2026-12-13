import type { Metadata } from "next";
import { Suspense } from "react";

import { CardTermsEditor } from "@/components/card-terms-editor";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Edit card terms" };

export default function CardTermsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <CardTermsEditor />
    </Suspense>
  );
}
