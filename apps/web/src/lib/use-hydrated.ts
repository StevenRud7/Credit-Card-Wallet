"use client";

import { useSyncExternalStore } from "react";

/** Nothing to subscribe to: the value only differs between server and client. */
const noop = () => undefined;
const subscribe = () => noop;

/**
 * False on the server and while hydrating, true afterwards. A view inside a Suspense
 * boundary (it reads the URL) can hydrate after other components filled the query cache;
 * rendering its placeholder until hydrated keeps the markup identical to the server's.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
