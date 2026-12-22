import { Sparkles } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Next card" };

// Placeholder: the next-card page (recommendations and the catalog) replaces this.
export default function NextCardPage() {
  return (
    <>
      <PageHeader
        title="Next card"
        description="Which card would add the most to your wallet, based on how you spend."
      />
      <EmptyState
        icon={Sparkles}
        title="Recommendations are on their way"
        action={
          <Button asChild>
            <Link href="/cards">Browse all cards</Link>
          </Button>
        }
      >
        This page will rank the cards that would earn you the most on top of the ones you already
        have, and show what each one adds and what your wallet already covers.
      </EmptyState>
    </>
  );
}
