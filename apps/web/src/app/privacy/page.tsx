import type { Metadata } from "next";

import { DraftBanner } from "@/components/draft-banner";

export const metadata: Metadata = { title: "Privacy policy (draft)" };

export default function PrivacyPage() {
  return (
    <article className="flex max-w-3xl flex-col gap-4 leading-relaxed">
      <h1 className="text-2xl font-semibold tracking-tight">Privacy policy</h1>
      <DraftBanner />

      <h2 className="mt-4 text-lg font-semibold">What we never collect</h2>
      <p>
        We never connect to your bank or card accounts and never ask for bank or issuer logins. We
        never store card numbers (not even the last four digits), security codes, expiration dates,
        or account numbers.
      </p>

      <h2 className="mt-4 text-lg font-semibold">What we store</h2>
      <ul className="list-disc pl-6">
        <li>
          Which card products you hold (for example &quot;Amex Gold&quot;), their open dates, and
          optional nicknames and notes.
        </li>
        <li>Spending you enter: date, merchant, amount, category, and which card you used.</li>
        <li>Your credit score as a range only (for example 740–799), never an exact number.</li>
        <li>
          Your email address, encrypted at rest, used only for your account and for emails you
          choose to receive.
        </li>
      </ul>

      <h2 className="mt-4 text-lg font-semibold">Statement imports</h2>
      <p>
        CSV files are read on your device. Only the date, description, amount, and an optional
        category are sent to us; the file itself is never uploaded or stored.
      </p>

      <h2 className="mt-4 text-lg font-semibold">Your choices</h2>
      <p>You can export all of your data or delete your account at any time.</p>
    </article>
  );
}
