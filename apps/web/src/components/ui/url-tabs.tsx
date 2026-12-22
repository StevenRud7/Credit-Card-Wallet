"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, type ComponentProps, type ReactNode } from "react";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

/** Pick the active tab from a query value; unknown or missing values fall back. */
export function resolveTab(raw: string | null, values: readonly string[], fallback: string): string {
  return raw !== null && values.includes(raw) ? raw : fallback;
}

/**
 * Tabs whose selection lives in the URL (`?tab=…` by default), so a tab can be linked to,
 * survives reload, and works with back/forward. Uses `useSearchParams`, so render it
 * inside a `<Suspense>` boundary. Children are the usual `TabsList` / `TabsContent`.
 */
export function UrlTabs({
  values,
  defaultValue,
  param = "tab",
  children,
  ...props
}: Omit<ComponentProps<typeof Tabs>, "value" | "defaultValue" | "onValueChange"> & {
  /** Every tab's value, in order. */
  values: readonly string[];
  defaultValue: string;
  param?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const value = resolveTab(searchParams.get(param), values, defaultValue);

  const onValueChange = useCallback(
    (next: string) => {
      const params = new URLSearchParams(searchParams.toString());
      // Keep the default tab's URL clean.
      if (next === defaultValue) params.delete(param);
      else params.set(param, next);
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [defaultValue, param, pathname, router, searchParams],
  );

  return (
    <Tabs value={value} onValueChange={onValueChange} {...props}>
      {children}
    </Tabs>
  );
}

export { TabsContent as UrlTabsContent, TabsList as UrlTabsList, TabsTrigger as UrlTabsTrigger };
