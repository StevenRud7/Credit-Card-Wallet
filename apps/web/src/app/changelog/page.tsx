import type { Metadata } from "next";

import { ChangelogPanel } from "@/components/changelog-panel";

export const metadata: Metadata = { title: "Data changelog" };

export default function ChangelogPage() {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Data changelog</h1>
        <p className="text-muted-foreground">
          Changes to card terms in our database, newest first. Cards in your wallet are listed at
          the top when something changes.
        </p>
      </div>
      <ChangelogPanel />
    </div>
  );
}
