"use client";

import { usePathname } from "next/navigation";
import { useSyncExternalStore, type ReactNode } from "react";

type Render = (pathname: string | null) => ReactNode;

/** Nothing to subscribe to: the value only differs between server and client. */
const noop = () => undefined;
const subscribe = () => noop;

function PathReader({ children }: { children: Render }) {
  return children(usePathname());
}

/**
 * Renders `children(pathname)` for highlighting the active destination; `pathname` is null
 * on the server and during hydration. The shell is part of every route's prerender, where
 * reading the URL needs a Suspense boundary, and a boundary in the shell changes hydration
 * order enough to expose pages that render from the query cache to hydration mismatches.
 * So the nav prerenders with no active item and picks it up right after hydrating.
 */
export function WithNavPath({ children }: { children: Render }) {
  const hydrated = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  return hydrated ? <PathReader>{children}</PathReader> : children(null);
}
