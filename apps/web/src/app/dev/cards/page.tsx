import type { Metadata } from "next";

import { GenericCard } from "@/components/generic-card";
import { LastVerifiedBadge } from "@/components/last-verified-badge";
import { VERIFY_WITH_ISSUER } from "@/lib/disclaimers";

export const metadata: Metadata = { title: "Card visuals (demo)" };

// Demo values only: illustrative colors, no issuer artwork (ground rule 4).
const SAMPLES = [
  {
    name: "Sapphire Preferred",
    issuer: "Chase",
    network: "Visa",
    color: "#22314f",
    verified: "2026-12-01",
  },
  {
    name: "Gold Card",
    issuer: "American Express",
    network: "Amex",
    color: "#b8860b",
    verified: null,
  },
  {
    name: "Venture X",
    issuer: "Capital One",
    network: "Visa",
    color: "#1f2937",
    verified: "2026-11-20",
  },
  { name: "Double Cash", issuer: "Citi", network: "Mastercard", color: "#00a3e0", verified: null },
  {
    name: "Platinum Card",
    issuer: "American Express",
    network: "Amex",
    color: "#e5e4e2",
    verified: null,
  },
  {
    name: "Freedom Flex",
    issuer: "Chase",
    network: "Mastercard",
    color: "#c0392b",
    verified: null,
  },
] as const;

export default function CardVisualsDemoPage() {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Generic card visuals</h1>
        <p className="text-muted-foreground">
          Our own visuals: a gradient from each card&apos;s color, with the name, issuer and network
          as text. No issuer logos or card art. Text contrast is guaranteed for any color.
        </p>
        <p className="text-sm text-muted-foreground">{VERIFY_WITH_ISSUER}</p>
      </div>
      <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {SAMPLES.map((card) => (
          <li key={card.name} className="flex flex-col gap-2">
            <GenericCard
              name={card.name}
              issuer={card.issuer}
              network={card.network}
              color={card.color}
            />
            <div>
              <LastVerifiedBadge date={card.verified} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
