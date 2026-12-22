"use client";

import { unwrap } from "@rp/api-client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type SyntheticEvent } from "react";

import { Field } from "@/components/auth-forms";
import { TwoFactorCard } from "@/components/two-factor-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { api, API_URL } from "@/lib/api";
import { errorMessage, formText, ME_QUERY_KEY, useMe, type Me } from "@/lib/auth";
import { formatDate } from "@rp/shared/format";

async function downloadExport() {
  const response = await fetch(`${API_URL}/api/v1/me/export`, { credentials: "include" });
  if (!response.ok) throw new Error("Export failed. Try again.");
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = `rewards-planner-export-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

function Profile({ me }: { me: Me }) {
  const queryClient = useQueryClient();
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: (body: { display_name: string }) => unwrap(api.PATCH("/api/v1/me", { body })),
    onSuccess: (data) => {
      queryClient.setQueryData(ME_QUERY_KEY, data);
      setSaved(true);
    },
  });
  const onSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSaved(false);
    save.mutate({
      display_name: formText(form, "display_name").trim(),
    });
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>Profile</CardTitle>
        <CardDescription>
          Member since {formatDate(me.created_at.slice(0, 10))}
          {me.auth_mode === "dev_local" ? " · local development user" : null}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <Field name="display_name" label="Name" defaultValue={me.display_name} maxLength={100} />
          <p className="text-sm text-muted-foreground">
            Time zone, theme and point values are on{" "}
            <Link href="/settings" className="underline">
              Settings
            </Link>
            .
          </p>
          {save.isError ? (
            <p role="alert" className="text-sm text-destructive">
              {errorMessage(save.error)}
            </p>
          ) : null}
          {saved ? (
            <p role="status" className="text-sm">
              Saved.
            </p>
          ) : null}
          <div>
            <Button type="submit" disabled={save.isPending}>
              Save
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function EmailCard({ me }: { me: Me }) {
  const resend = useMutation({
    mutationFn: () => unwrap(api.POST("/api/v1/auth/resend-verification")),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Email</CardTitle>
        <CardDescription>Stored encrypted. Only you can see it here.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span>{me.email}</span>
          {me.email_verified ? (
            <Badge variant="secondary">Verified</Badge>
          ) : (
            <Badge variant="outline" className="border-warning text-warning">
              Not verified
            </Badge>
          )}
        </div>
        {!me.email_verified ? (
          <div>
            <Button
              variant="outline"
              disabled={resend.isPending || resend.isSuccess}
              onClick={() => {
                resend.mutate();
              }}
            >
              {resend.isSuccess ? "Link sent" : "Send verification link"}
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function DataCard({ me }: { me: Me }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const accounts = me.auth_mode === "accounts";

  const logoutAll = useMutation({
    mutationFn: () => unwrap(api.POST("/api/v1/auth/logout-all")),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
      router.push("/login");
    },
  });
  const remove = useMutation({
    mutationFn: (password: string) => unwrap(api.DELETE("/api/v1/me", { body: { password } })),
    onSuccess: () => {
      queryClient.clear();
      router.push("/");
    },
  });
  const onDelete = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    remove.mutate(formText(new FormData(event.currentTarget), "password"));
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Your data</CardTitle>
        <CardDescription>Download everything we store about you, or delete it.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() => {
              setError(null);
              downloadExport().catch((e: unknown) => {
                setError(e instanceof Error ? e.message : "Export failed.");
              });
            }}
          >
            Download my data (JSON)
          </Button>
          {accounts ? (
            <Button
              variant="outline"
              disabled={logoutAll.isPending}
              onClick={() => {
                logoutAll.mutate();
              }}
            >
              Sign out of all devices
            </Button>
          ) : null}
        </div>
        {error ? (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        ) : null}
        {accounts ? (
          confirming ? (
            <form onSubmit={onDelete} className="flex flex-col gap-3 rounded-lg border p-3">
              <p>
                This permanently deletes your account, your email address and all of your data. It
                can&apos;t be undone.
              </p>
              <Field
                name="password"
                label="Confirm with your password"
                type="password"
                autoComplete="current-password"
              />
              {remove.isError ? (
                <p role="alert" className="text-destructive">
                  {errorMessage(remove.error)}
                </p>
              ) : null}
              <div className="flex gap-2">
                <Button type="submit" variant="destructive" disabled={remove.isPending}>
                  Delete my account
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setConfirming(false);
                  }}
                >
                  Cancel
                </Button>
              </div>
            </form>
          ) : (
            <div>
              <Button
                variant="destructive"
                onClick={() => {
                  setConfirming(true);
                }}
              >
                Delete account…
              </Button>
            </div>
          )
        ) : (
          <p className="text-muted-foreground">The local development user can&apos;t be deleted.</p>
        )}
      </CardContent>
    </Card>
  );
}

export function AccountPanel() {
  const me = useMe();
  if (me.isPending) return <Skeleton className="h-64 w-full" />;
  if (me.isError) {
    return <p className="text-sm text-destructive">Couldn&apos;t load your account.</p>;
  }
  if (me.data === null) {
    return (
      <p className="text-sm">
        You&apos;re signed out.{" "}
        <Link href="/login" className="underline">
          Sign in
        </Link>
      </p>
    );
  }
  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <Profile me={me.data} />
      {me.data.auth_mode === "accounts" && me.data.email ? <EmailCard me={me.data} /> : null}
      {me.data.auth_mode === "accounts" ? <TwoFactorCard /> : null}
      <DataCard me={me.data} />
    </div>
  );
}
