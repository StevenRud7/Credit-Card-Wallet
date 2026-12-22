import type { Metadata } from "next";

import { CoverageView } from "@/components/coverage-view";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Coverage" };

export default function CoveragePage() {
  return (
    <>
      <PageHeader
        title="Coverage"
        description="Which card to use for each kind of purchase, where your cards overlap, and where they leave gaps."
      />
      <CoverageView />
    </>
  );
}
