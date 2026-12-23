/** Which reminder kinds are on, synced with the API (shared with the web's Settings). */
import { unwrap, type components } from "@rp/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/api";

export type Preferences = components["schemas"]["NotificationPreferences"];
export type ReminderKind = keyof Preferences;

/** The same key as the web, so both read the same cache shape. */
export const PREFERENCES_KEY = ["me", "notification-preferences"] as const;
export const REMINDERS_KEY = ["reminders"] as const;

export const KINDS: { kind: ReminderKind; label: string; detail: string }[] = [
  {
    kind: "signup_bonus_deadline",
    label: "Sign-up bonus deadlines",
    detail: "30, 14, 7, 3 and 1 days before the last day to reach a minimum spend.",
  },
  {
    kind: "credit_reset",
    label: "Credits about to reset",
    detail: "A week before a statement credit with money left resets.",
  },
  {
    kind: "annual_fee_upcoming",
    label: "Annual fee coming up",
    detail: "30 days before an annual fee, so you can decide whether to keep the card.",
  },
  {
    kind: "rotating_activation",
    label: "Rotating categories",
    detail: "When a quarter's categories open, and a week before the activation deadline.",
  },
];

export function usePreferences() {
  return useQuery({
    queryKey: PREFERENCES_KEY,
    queryFn: () => unwrap(api.GET("/api/v1/me/notification-preferences")),
  });
}

/** Flip one kind. Optimistic: the switch moves at once and rolls back if saving fails. */
export function useSetPreference() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (change: Partial<Preferences>) =>
      unwrap(api.PUT("/api/v1/me/notification-preferences", { body: change })),
    onMutate: async (change) => {
      await queryClient.cancelQueries({ queryKey: PREFERENCES_KEY });
      const before = queryClient.getQueryData<Preferences>(PREFERENCES_KEY);
      if (before) queryClient.setQueryData<Preferences>(PREFERENCES_KEY, { ...before, ...change });
      return { before };
    },
    onError: (_error, _change, context) => {
      if (context?.before) queryClient.setQueryData(PREFERENCES_KEY, context.before);
    },
    onSuccess: (data) => {
      queryClient.setQueryData(PREFERENCES_KEY, data);
    },
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: REMINDERS_KEY });
    },
  });
}
