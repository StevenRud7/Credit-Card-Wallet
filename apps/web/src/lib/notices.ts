"use client";

import { unwrap } from "@rp/api-client";
import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api";
import { useMe } from "@/lib/auth";

export const NOTICES_KEY = ["me", "notices"] as const;

/** Your notices: card data changes for cards in your wallet, and reminders (only while
 * signed in). */
export function useNotices() {
  const me = useMe();
  return useQuery({
    queryKey: NOTICES_KEY,
    queryFn: () => unwrap(api.GET("/api/v1/me/notices")),
    enabled: me.data != null,
    refetchInterval: 5 * 60_000,
  });
}
