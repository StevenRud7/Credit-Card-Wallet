"use client";

import { unwrap } from "@rp/api-client";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/auth";
import { formatDate } from "@rp/shared/format";
import { NOTICES_KEY, useNotices } from "@/lib/notices";

const PAGE = 50;

/** Your notices: changes to cards in your wallet and reminders, with "mark read". */
function YourCards() {
  const notices = useNotices();
  const queryClient = useQueryClient();
  const markRead = useMutation({
    mutationFn: (id: string | null) =>
      id
        ? unwrap(
            api.POST("/api/v1/me/notices/{notice_id}/read", {
              params: { path: { notice_id: id } },
            }),
          )
        : unwrap(api.POST("/api/v1/me/notices/read-all")),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: NOTICES_KEY });
    },
  });
  if (!notices.data || notices.data.notices.length === 0) return null;
  const { notices: items, unread_count: unread } = notices.data;
  return (
    <Card id="your-cards">
      <CardHeader>
        <CardTitle>
          <h2 className="text-base font-semibold">
            Your notices{unread > 0 ? ` (${unread} new)` : ""}
          </h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <ul className="flex flex-col gap-2">
          {items.map((n) => (
            <li key={n.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {n.read_at === null ? <Badge>New</Badge> : null}
              {n.kind === "card_data_change" ? (
                <>
                  <span className="text-muted-foreground tabular-nums">
                    {n.changed_on ? formatDate(n.changed_on) : ""}
                  </span>
                  {n.card ? (
                    <Link href={`/cards/${n.card.slug}`} className="font-medium underline">
                      {n.card.name}
                    </Link>
                  ) : null}
                  <span>{n.summary}</span>
                </>
              ) : (
                <>
                  {n.href ? (
                    <Link href={n.href} className="font-medium underline">
                      {n.title ?? "Reminder"}
                    </Link>
                  ) : (
                    <span className="font-medium">{n.title ?? "Reminder"}</span>
                  )}
                  <span>{n.summary}</span>
                </>
              )}
              {n.read_at === null ? (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={markRead.isPending}
                  aria-label={`Mark "${n.summary}" as read`}
                  onClick={() => {
                    markRead.mutate(n.id);
                  }}
                >
                  Mark read
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
        {unread > 1 ? (
          <div>
            <Button
              size="sm"
              variant="outline"
              disabled={markRead.isPending}
              onClick={() => {
                markRead.mutate(null);
              }}
            >
              Mark all read
            </Button>
          </div>
        ) : null}
        {markRead.isError ? (
          <p role="alert" className="text-destructive">
            {errorMessage(markRead.error)}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

/** The public data changelog, newest first. */
export function ChangelogPanel() {
  const [offset, setOffset] = useState(0);
  const log = useQuery({
    queryKey: ["changelog", offset],
    queryFn: () =>
      unwrap(api.GET("/api/v1/changelog", { params: { query: { limit: PAGE, offset } } })),
    placeholderData: keepPreviousData,
  });
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <YourCards />
      {log.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : log.isError ? (
        <p role="alert" className="text-sm text-destructive">
          Couldn&apos;t load the changelog.
        </p>
      ) : (
        <section aria-labelledby="all-changes" className="flex flex-col gap-3">
          <h2 id="all-changes" className="text-lg font-semibold">
            All changes
          </h2>
          <p className="text-sm text-muted-foreground">{log.data.disclaimer}</p>
          {log.data.entries.length === 0 ? (
            <p className="text-sm text-muted-foreground">No changes recorded yet.</p>
          ) : (
            <ol className="flex flex-col gap-2 text-sm">
              {log.data.entries.map((e) => (
                <li key={e.id} className="flex flex-wrap gap-x-3 rounded-lg border px-3 py-2">
                  <span className="w-28 shrink-0 text-muted-foreground tabular-nums">
                    {formatDate(e.changed_on)}
                  </span>
                  <span className="flex-1">
                    {e.card ? (
                      <Link href={`/cards/${e.card.slug}`} className="font-medium underline">
                        {e.card.name}
                      </Link>
                    ) : (
                      <span className="font-medium">All cards</span>
                    )}
                    : {e.summary}
                    {e.details ? (
                      <span className="block text-xs text-muted-foreground">{e.details}</span>
                    ) : null}
                  </span>
                </li>
              ))}
            </ol>
          )}
          <div className="flex items-center gap-2 text-sm">
            <Button
              size="sm"
              variant="outline"
              disabled={offset === 0}
              onClick={() => {
                setOffset(Math.max(0, offset - PAGE));
              }}
            >
              Newer
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={offset + PAGE >= log.data.total}
              onClick={() => {
                setOffset(offset + PAGE);
              }}
            >
              Older
            </Button>
            <span className="text-muted-foreground">
              {log.data.total === 0
                ? ""
                : `${offset + 1}–${Math.min(offset + PAGE, log.data.total)} of ${log.data.total}`}
            </span>
          </div>
        </section>
      )}
    </div>
  );
}
