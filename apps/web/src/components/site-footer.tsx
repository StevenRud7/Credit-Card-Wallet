import Link from "next/link";

import { NOT_FINANCIAL_ADVICE, VERIFY_WITH_ISSUER } from "@rp/shared/disclaimers";

const LINKS = [
  { href: "/disclaimer", label: "Disclaimer" },
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
  { href: "/credits", label: "Data sources" },
] as const;

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t">
      <div className="page-container flex flex-col gap-3 py-6 text-xs leading-relaxed text-muted-foreground md:flex-row md:items-center md:justify-between">
        <p className="max-w-2xl">
          <strong className="font-semibold text-foreground">{NOT_FINANCIAL_ADVICE}</strong>{" "}
          {VERIFY_WITH_ISSUER} We never link bank accounts and use no referral or affiliate links.
        </p>
        <nav aria-label="Legal and data">
          <ul className="-mx-2 flex flex-wrap gap-x-1 gap-y-1">
            {LINKS.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  className="inline-flex min-h-8 items-center rounded-md px-2 hover:bg-muted hover:text-foreground"
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </footer>
  );
}
