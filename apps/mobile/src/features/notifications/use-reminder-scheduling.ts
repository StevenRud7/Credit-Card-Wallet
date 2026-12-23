/**
 * Keeps the phone's scheduled reminders in step with the server (wired in the root layout).
 *
 * When signed in and notifications are allowed: fetch GET /reminders (60 days ahead) and
 * replace our scheduled notifications. Runs at start, when the app returns to the
 * foreground, and (debounced) when cards, spending, credits, bonuses or reminder
 * preferences change in the query cache. Signing out cancels ours. If the server can't be
 * reached, what's already scheduled stays as it is.
 */
import { unwrap } from "@rp/api-client";
import { useQueryClient, type Query, type QueryClient } from "@tanstack/react-query";
import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";
import { useEffect } from "react";
import { AppState } from "react-native";

import { readPermission } from "@/features/notifications/permission";
import { REMINDERS_KEY } from "@/features/notifications/preferences";
import { cancelOurs, hrefOf, syncReminders } from "@/features/notifications/scheduler";
import { api } from "@/lib/api";
import { toAppHref } from "@/lib/links";
import { useSession } from "@/lib/session";

export const HORIZON_DAYS = 60;
export const DEBOUNCE_MS = 1500;

/** Queries whose data can change what's due: wallet, spending, credits, bonuses, prefs. */
export function affectsReminders(query: Pick<Query, "queryKey">): boolean {
  const [root, second] = query.queryKey;
  if (root === "wallet" || root === "transactions" || root === "credits") return true;
  if (root === "cards") return true; // per-card fee check, sign-up bonus
  return root === "me" && second === "notification-preferences";
}

/** GET /reminders for the scheduling horizon (shared by the hook and Settings). */
export const remindersQuery = {
  queryKey: [...REMINDERS_KEY, HORIZON_DAYS] as const,
  queryFn: () =>
    unwrap(api.GET("/api/v1/reminders", { params: { query: { days: HORIZON_DAYS } } })),
};

export function fetchReminders(queryClient: QueryClient) {
  return queryClient.query({ ...remindersQuery, staleTime: 0 });
}

/** Fetch and schedule now. Never throws: a denied permission or no server is a no-op. */
export async function refreshReminders(queryClient: QueryClient): Promise<number | null> {
  try {
    if ((await readPermission()) !== "granted") return null;
    const { reminders } = await fetchReminders(queryClient);
    return (await syncReminders(reminders)).scheduled;
  } catch {
    return null;
  }
}

/** Banners while the app is open too (reminders are timely, not noisy). */
export function configureNotificationHandler(): void {
  Notifications.setNotificationHandler({
    handleNotification: () =>
      Promise.resolve({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: false,
        shouldSetBadge: false,
      }),
  });
}

export function useReminderScheduling(): void {
  const queryClient = useQueryClient();
  const signedIn = useSession().state === "signed-in";

  useEffect(() => {
    if (!signedIn) {
      void cancelOurs().catch(() => undefined);
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void refreshReminders(queryClient), DEBOUNCE_MS);
    };
    void refreshReminders(queryClient);
    const appState = AppState.addEventListener("change", (next) => {
      if (next === "active") later();
    });
    const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
      if (
        event.type === "updated" &&
        event.action.type === "success" &&
        affectsReminders(event.query)
      ) {
        later();
      }
    });
    return () => {
      if (timer) clearTimeout(timer);
      appState.remove();
      unsubscribe();
    };
  }, [signedIn, queryClient]);
}

/**
 * Tapping a reminder opens where you act on it. `useLastNotificationResponse` also returns
 * the tap that launched the app (a cold start), so both cases go through here.
 */
export function useReminderLinks(): void {
  const router = useRouter();
  const signedIn = useSession().state === "signed-in";
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!signedIn || !response) return;
    if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const href = hrefOf(response.notification.request.content);
    if (href === null) return;
    Notifications.clearLastNotificationResponse();
    // navigate (not push): from the Settings sheet it returns to the tabs first.
    router.navigate(toAppHref(href));
  }, [signedIn, response, router]);
}
