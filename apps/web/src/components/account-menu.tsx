"use client";

import { unwrap } from "@rp/api-client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Bell } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { ME_QUERY_KEY, useMe } from "@/lib/auth";
import { useNotices } from "@/lib/notices";
import { unreadLabel } from "@/lib/reports";

/** Unread card-data notices: a small count that links to them on the changelog page. */
function NoticesIndicator() {
  const notices = useNotices();
  const unread = notices.data?.unread_count ?? 0;
  if (unread === 0) return null;
  return (
    <Link
      href="/changelog#your-cards"
      className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground"
      aria-label={`${unread} unread ${unread === 1 ? "update" : "updates"} about your cards`}
    >
      <Bell aria-hidden="true" className="size-4" />
      <span className="rounded-full bg-primary px-1.5 text-xs font-medium text-primary-foreground tabular-nums">
        {unreadLabel(unread)}
      </span>
    </Link>
  );
}

/** Header account controls: sign-in links in accounts mode, the user's name otherwise. */
export function AccountMenu() {
  const me = useMe();
  const router = useRouter();
  const queryClient = useQueryClient();
  const logout = useMutation({
    mutationFn: () => unwrap(api.POST("/api/v1/auth/logout")),
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
      router.push("/login");
    },
  });

  if (me.isPending || me.isError) return null;
  if (me.data === null) {
    return (
      <div className="flex items-center gap-3 text-sm">
        <Link href="/login" className="hover:underline">
          Sign in
        </Link>
        <Button
          size="sm"
          onClick={() => {
            router.push("/register");
          }}
        >
          Create account
        </Button>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-3 text-sm">
      <NoticesIndicator />
      {me.data.is_admin ? (
        <Link href="/admin" className="text-muted-foreground hover:text-foreground">
          Admin
        </Link>
      ) : null}
      <Link href="/account" className="text-muted-foreground hover:text-foreground">
        {me.data.display_name}
      </Link>
      {me.data.auth_mode === "accounts" ? (
        <Button
          size="sm"
          variant="ghost"
          disabled={logout.isPending}
          onClick={() => {
            logout.mutate();
          }}
        >
          Sign out
        </Button>
      ) : null}
    </div>
  );
}
