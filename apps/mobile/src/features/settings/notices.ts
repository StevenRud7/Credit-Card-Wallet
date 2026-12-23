/** Your notices: card data changes and reminders (GET /me/notices), the same as the web. */
import { unwrap, type components } from "@rp/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/api";

export type Notice = components["schemas"]["NoticeOut"];

/** The web's key, so invalidation reads the same. */
export const NOTICES_KEY = ["me", "notices"] as const;

export function useNotices() {
  return useQuery({
    queryKey: NOTICES_KEY,
    queryFn: () => unwrap(api.GET("/api/v1/me/notices")),
    refetchInterval: 5 * 60_000,
  });
}

/** Mark one notice read (an id) or all of them (null). */
export function useMarkRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string | null) =>
      id
        ? unwrap(
            api.POST("/api/v1/me/notices/{notice_id}/read", {
              params: { path: { notice_id: id } },
            }),
          )
        : unwrap(api.POST("/api/v1/me/notices/read-all")),
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: NOTICES_KEY });
      const before =
        queryClient.getQueryData<components["schemas"]["NoticesResponse"]>(NOTICES_KEY);
      if (before) {
        const now = new Date().toISOString();
        const notices = before.notices.map((n) =>
          id === null || n.id === id ? { ...n, read_at: n.read_at ?? now } : n,
        );
        queryClient.setQueryData(NOTICES_KEY, {
          notices,
          unread_count: notices.filter((n) => n.read_at === null).length,
        });
      }
      return { before };
    },
    onError: (_error, _id, context) => {
      if (context?.before) queryClient.setQueryData(NOTICES_KEY, context.before);
    },
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: NOTICES_KEY });
    },
  });
}

/** Where a notice leads: a reminder's card page tab, or the card that changed. */
export function noticeHref(n: Notice): string | null {
  if (n.href) return n.href;
  if (n.card) return `/card/${n.card.slug}`;
  return null;
}

export function noticeTitle(n: Notice): string {
  if (n.title) return n.title;
  return n.card ? `${n.card.name} changed` : "Card data changed";
}
