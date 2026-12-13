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
  { href: "/settings", label: "Settings" },
  { href: "/dev/cards", label: "Card visuals" },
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
        <nav aria-label="Main" className="flex flex-1 gap-4 text-sm">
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
