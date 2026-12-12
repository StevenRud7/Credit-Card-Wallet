import type { Metadata } from "next";

import { DraftBanner } from "@/components/draft-banner";

export const metadata: Metadata = { title: "Terms of use (draft)" };

export default function TermsPage() {
  return (
    <article className="flex max-w-3xl flex-col gap-4 leading-relaxed">
      <h1 className="text-2xl font-semibold tracking-tight">Terms of use</h1>
      <DraftBanner />
      <h2 className="mt-4 text-lg font-semibold">Information only</h2>
      <p>
        This service provides general information to help you compare credit card rewards. It is not
        financial advice and does not consider your full financial situation.
      </p>
      <h2 className="mt-4 text-lg font-semibold">Card data</h2>
      <p>
        Card terms change. We verify card data against issuer websites, but it may be out of date or
        incomplete. Always verify with the issuer before applying.
      </p>
      <h2 className="mt-4 text-lg font-semibold">No affiliation</h2>
      <p>
        We are not affiliated with any card issuer and do not use referral or affiliate links. Card
        names are the property of their respective owners.
      </p>
    </article>
  );
}
