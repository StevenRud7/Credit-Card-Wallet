"use client";

import { cn } from "cn";
import Link from "next/link";

import { AccountMenu } from "@/components/account-menu";
import { WithNavPath } from "@/components/with-nav-path";
import { isNavActive, PRIMARY_NAV } from "@/lib/nav";

/** The wordmark: two overlapping cards, the app's core idea (where your cards overlap). */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("size-8 shrink-0", className)}>
      <rect width="32" height="32" rx="9" className="fill-primary" />
      <rect
        x="6"
        y="9"
        width="14"
        height="10"
        rx="2.5"
        className="fill-primary-foreground"
        opacity="0.55"
      />
      <rect x="12" y="13" width="14" height="10" rx="2.5" className="fill-primary-foreground" />
    </svg>
  );
}

/** The desktop destinations. */
function DesktopNavList({ pathname }: { pathname: string | null }) {
  return (
    <ul className="flex items-center gap-1">
      {PRIMARY_NAV.map((item) => {
        const active = pathname !== null && isNavActive(item, pathname);
        const Icon = item.icon;
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              title={item.description}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-10 items-center gap-2 rounded-full px-3.5 text-sm font-medium whitespace-nowrap transition-colors",
                active
                  ? "bg-primary-soft text-primary"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <Icon aria-hidden="true" className="size-4" />
              {item.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Top bar. Desktop: wordmark, the five destinations and the account menu on one line.
 * Phones: wordmark and account menu only; the destinations live in the bottom tab bar.
 */
export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b bg-background/80 backdrop-blur-md supports-[backdrop-filter]:bg-background/70">
      <div className="page-container flex h-(--header-height) items-center gap-4 md:gap-8">
        <Link
          href="/"
          className="-m-1 flex items-center gap-2.5 rounded-lg p-1 font-semibold tracking-tight"
        >
          <BrandMark />
          <span className="text-[0.95rem]">Rewards Planner</span>
        </Link>
        <nav aria-label="Main" className="hidden flex-1 md:block">
          <WithNavPath>{(pathname) => <DesktopNavList pathname={pathname} />}</WithNavPath>
        </nav>
        <div className="ml-auto flex items-center gap-1 md:ml-0">
          <AccountMenu />
        </div>
      </div>
    </header>
  );
}
