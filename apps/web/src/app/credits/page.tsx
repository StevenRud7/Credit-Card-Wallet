import type { Metadata } from "next";

import { AttributionsList } from "@/components/attributions-list";

export const metadata: Metadata = { title: "Data sources & credits" };

export default function CreditsPage() {
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Data sources &amp; credits</h1>
        <p className="text-muted-foreground">
          Card data is curated by hand and verified against issuer websites. Open datasets are used
          only as draft input and are credited below under their licenses.
        </p>
      </div>
      <AttributionsList />
    </div>
  );
}
