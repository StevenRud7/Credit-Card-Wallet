"use client";

import { cn } from "cn";
import Link from "next/link";

import { WithNavPath } from "@/components/with-nav-path";
import { isNavActive, PRIMARY_NAV } from "@/lib/nav";

/** The tabs. */
function TabList({ pathname }: { pathname: string | null }) {
  return (
    <ul className="grid h-(--tabbar-height) grid-cols-5">
      {PRIMARY_NAV.map((item) => {
        const active = pathname !== null && isNavActive(item, pathname);
        const Icon = item.icon;
        return (
          <li key={item.href} className="flex">
            <Link
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "group flex flex-1 flex-col items-center justify-center gap-1 text-[0.6875rem] font-medium transition-colors",
                active ? "text-primary" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <span
                className={cn(
                  "flex h-7 w-12 items-center justify-center rounded-full transition-colors",
                  active && "bg-primary-soft",
                )}
              >
                <Icon aria-hidden="true" className="size-5" strokeWidth={active ? 2.25 : 1.75} />
              </span>
              {item.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Phone navigation: the five destinations, fixed to the bottom within thumb reach.
 * The layout pads the page by the bar's height (`pb-tabbar`) so it never covers content.
 */
export function BottomTabBar() {
  return (
    <nav
      aria-label="Main"
      className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t bg-background/90 backdrop-blur-md md:hidden"
    >
      <WithNavPath>{(pathname) => <TabList pathname={pathname} />}</WithNavPath>
    </nav>
  );
}
