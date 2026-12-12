import Link from "next/link";

import { NOT_FINANCIAL_ADVICE } from "@/lib/disclaimers";

const LINKS = [
  { href: "/disclaimer", label: "Disclaimer" },
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
  { href: "/credits", label: "Data sources & credits" },
] as const;

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-6 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <p>
          <strong className="font-medium text-foreground">{NOT_FINANCIAL_ADVICE}</strong> General
          information to help compare card rewards. We never link bank accounts and use no referral
          or affiliate links.
        </p>
        <nav aria-label="Footer" className="flex flex-wrap gap-4">
          {LINKS.map((link) => (
            <Link key={link.href} href={link.href} className="hover:text-foreground">
              {link.label}
            </Link>
          ))}
        </nav>
      </div>
    </footer>
  );
}
