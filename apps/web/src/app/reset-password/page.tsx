import type { Metadata } from "next";
import { Suspense } from "react";

import { ResetPasswordForm } from "@/components/auth-forms";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Choose a new password", robots: { index: false } };

// The token comes from the emailed link's query string, read on the client.
export default function Page() {
  return (
    <Suspense fallback={<Skeleton className="mx-auto h-48 w-full max-w-md" />}>
      <ResetPasswordForm />
    </Suspense>
  );
}
