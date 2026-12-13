"use client";

import { unwrap } from "@rp/api-client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTheme } from "next-themes";
import { useEffect, useRef } from "react";

import { api } from "@/lib/api";
import { ME_QUERY_KEY, useMe, type Me } from "@/lib/auth";

export type ThemeChoice = Me["theme"];

export function isThemeChoice(value: string | undefined): value is ThemeChoice {
  return value === "system" || value === "light" || value === "dark";
}

/**
 * The theme, saved to your account when you're signed in (so it follows you to other
 * devices) and to this browser always.
 */
export function useSavedTheme() {
  const { theme, setTheme } = useTheme();
  const me = useMe();
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: (choice: ThemeChoice) =>
      unwrap(api.PATCH("/api/v1/me", { body: { theme: choice } })),
    onSuccess: (data) => {
      queryClient.setQueryData(ME_QUERY_KEY, data);
    },
  });
  const current: ThemeChoice = isThemeChoice(theme) ? theme : "system";
  const choose = (choice: ThemeChoice) => {
    setTheme(choice);
    if (me.data) save.mutate(choice);
  };
  return { theme: current, choose, saving: save.isPending, error: save.error };
}

/** Apply the account's saved theme once it loads (e.g. on a new device). */
export function ThemeSync() {
  const { setTheme } = useTheme();
  const me = useMe();
  const applied = useRef<string | null>(null);
  const saved = me.data?.theme;
  useEffect(() => {
    if (saved && applied.current !== saved) {
      applied.current = saved;
      setTheme(saved);
    }
  }, [saved, setTheme]);
  return null;
}
