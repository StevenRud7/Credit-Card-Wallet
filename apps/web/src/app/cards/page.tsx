import type { Metadata } from "next";

import { CatalogCardsList } from "@/components/catalog-cards-list";

export const metadata: Metadata = { title: "Cards" };

export default function CardsPage() {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Cards</h1>
        <p className="text-muted-foreground">
          Cards whose terms we&apos;ve checked against the issuer&apos;s own website. Point values
          are default estimates; you&apos;ll be able to change them.
        </p>
      </div>
      <CatalogCardsList />
    </div>
  );
}
