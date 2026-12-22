import { Layers } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Coverage" };

// Placeholder: the coverage page (overlap, gaps, which card to use) replaces this.
export default function CoveragePage() {
  return (
    <>
      <PageHeader
        title="Coverage"
        description="Where your cards overlap, where they leave gaps, and which card to use for each kind of purchase."
      />
      <EmptyState
        icon={Layers}
        title="Your coverage map is on its way"
        action={
          <Button asChild>
            <Link href="/wallet">Add your cards</Link>
          </Button>
        }
      >
        Once your cards are in, this page shows each spending category, the card that earns the
        most there, the cards that double up, and the categories none of your cards cover well.
      </EmptyState>
    </>
  );
}
