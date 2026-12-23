/**
 * Notification permission, read without prompting. The app never asks at launch: the
 * Settings > Notifications screen explains reminders first, then asks (HIG "Requesting
 * permission"). Re-read whenever the app comes back to the foreground, since the user may
 * have changed it in iOS Settings.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PermissionStatus } from "expo";
import * as Notifications from "expo-notifications";
import { IosAuthorizationStatus } from "expo-notifications";
import { useCallback, useEffect } from "react";
import { AppState } from "react-native";

export type PermissionState = "granted" | "denied" | "undetermined" | "unavailable";

export const PERMISSION_KEY = ["notifications", "permission"] as const;

export function permissionState(p: Notifications.NotificationPermissionsStatus): PermissionState {
  const provisional = p.ios?.status === IosAuthorizationStatus.PROVISIONAL;
  if (p.granted || provisional) return "granted";
  if (p.status === PermissionStatus.DENIED || !p.canAskAgain) return "denied";
  return "undetermined";
}

export async function readPermission(): Promise<PermissionState> {
  try {
    return permissionState(await Notifications.getPermissionsAsync());
  } catch {
    return "unavailable";
  }
}

/** Show the system prompt (only call this after explaining why). */
export async function askPermission(): Promise<PermissionState> {
  try {
    return permissionState(
      await Notifications.requestPermissionsAsync({
        ios: { allowAlert: true, allowSound: true, allowBadge: false },
      }),
    );
  } catch {
    return "unavailable";
  }
}

export function usePermission() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: PERMISSION_KEY, queryFn: readPermission, staleTime: 0 });
  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active") void queryClient.invalidateQueries({ queryKey: PERMISSION_KEY });
    });
    return () => {
      sub.remove();
    };
  }, [queryClient]);
  const request = useCallback(async () => {
    const state = await askPermission();
    queryClient.setQueryData(PERMISSION_KEY, state);
    return state;
  }, [queryClient]);
  return { state: query.data, request };
}
