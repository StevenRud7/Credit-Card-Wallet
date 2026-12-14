import Link from "next/link";

import { AccountMenu } from "@/components/account-menu";
import { ThemeToggle } from "@/components/theme-toggle";

const NAV = [
  { href: "/", label: "Dashboard" },
  { href: "/best-card", label: "Best card" },
  { href: "/spending", label: "Spending" },
  { href: "/transactions", label: "Transactions" },
  { href: "/recurring", label: "Recurring" },
  { href: "/wallet", label: "Wallet" },
  { href: "/cards", label: "Cards" },
  { href: "/fit", label: "Fit" },
  { href: "/what-if", label: "What-if" },
  { href: "/ecosystem", label: "Ecosystem" },
  { href: "/planner", label: "Planner" },
  { href: "/household", label: "Household" },
  { href: "/settings", label: "Settings" },
  { href: "/dev/cards", label: "Card visuals" },
  { href: "/dev/overlap", label: "Overlap prototypes" },
  { href: "/credits", label: "Data sources" },
  { href: "/changelog", label: "Changelog" },
] as const;

export function SiteHeader() {
  return (
    <header className="border-b">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-4">
        <Link href="/" className="font-semibold tracking-tight">
          Rewards Planner
        </Link>
        <nav
          aria-label="Main"
          className="flex flex-1 gap-4 overflow-x-auto whitespace-nowrap text-sm"
        >
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="text-muted-foreground hover:text-foreground focus-visible:text-foreground"
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <AccountMenu />
        <ThemeToggle />
      </div>
    </header>
  );
}
