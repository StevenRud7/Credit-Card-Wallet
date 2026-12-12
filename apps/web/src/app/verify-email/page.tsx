import type { Metadata } from "next";
import { Suspense } from "react";

import { VerifyEmail } from "@/components/auth-forms";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Confirm your email", robots: { index: false } };

// The token comes from the emailed link's query string, read on the client.
export default function Page() {
  return (
    <Suspense fallback={<Skeleton className="mx-auto h-48 w-full max-w-md" />}>
      <VerifyEmail />
    </Suspense>
  );
}
