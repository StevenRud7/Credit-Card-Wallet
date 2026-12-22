import type { Metadata } from "next";
import { Suspense } from "react";

import { SettingsPanel } from "@/components/settings-panel";
import { LoadingBlock } from "@/components/ui/status-blocks";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    // The tab (?tab=), the theme and the device's time zone are read in the browser.
    <Suspense fallback={<LoadingBlock variant="panel" label="Loading your settings" />}>
      <SettingsPanel />
    </Suspense>
  );
}
