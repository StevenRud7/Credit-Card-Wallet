import type { Metadata } from "next";

import { EcosystemView } from "@/components/ecosystem-view";

export const metadata: Metadata = { title: "Ecosystem" };

export default function EcosystemPage() {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Your points ecosystem</h1>
        <p className="text-muted-foreground">
          The programs your cards earn, the pooling that&apos;s working for you (including through
          household members&apos; cards), and pooling you could unlock. Values use your last 12
          months of spending.
        </p>
      </div>
      <EcosystemView />
    </div>
  );
}
