import type { Metadata } from "next";

import { CardGallery } from "@/app/dev/cards/gallery";
import { VERIFY_WITH_ISSUER } from "@rp/shared/disclaimers";

export const metadata: Metadata = { title: "Card visuals (demo)" };

export default function CardVisualsDemoPage() {
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Generic card visuals</h1>
        <p className="text-muted-foreground">
          Our own abstract looks, one style per issuer, from each card&apos;s color. Cards with a
          $250+ annual fee are metal, cards with any fee have a satin finish. Name, issuer and
          network are plain text: no issuer logos, card art or numbers.
        </p>
        <p className="text-sm text-muted-foreground">{VERIFY_WITH_ISSUER}</p>
      </div>
      <CardGallery />
    </div>
  );
}
