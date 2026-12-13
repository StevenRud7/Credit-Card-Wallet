import type { Metadata } from "next";
import { Suspense } from "react";

import { SettingsPanel } from "@/components/settings-panel";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      {/* The time-zone list and device zone come from the browser. */}
      <Suspense fallback={<Skeleton className="h-64 w-full" />}>
        <SettingsPanel />
      </Suspense>
    </div>
  );
}
