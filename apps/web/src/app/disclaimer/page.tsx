import type { Metadata } from "next";

import { DisclaimersText } from "@/components/disclaimers-text";
import { DraftBanner } from "@/components/draft-banner";

export const metadata: Metadata = { title: "Disclaimer" };

export default function DisclaimerPage() {
  return (
    <article className="flex max-w-3xl flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">Disclaimer</h1>
      <DraftBanner />
      <DisclaimersText />
    </article>
  );
}
