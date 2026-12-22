"use client";

import { unwrap, type components } from "@rp/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Monitor, Moon, Sun } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { SELECT_CLASS } from "@/components/spending-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { HouseholdPanel } from "@/components/household-panel";
import { InlineNotice } from "@/components/ui/inline-notice";
import { PageHeader } from "@/components/ui/page-header";
import { Section } from "@/components/ui/section";
import { ErrorBlock, LoadingBlock } from "@/components/ui/status-blocks";
import { UrlTabs, UrlTabsContent, UrlTabsList, UrlTabsTrigger } from "@/components/ui/url-tabs";
import { api } from "@/lib/api";
import { errorMessage, ME_QUERY_KEY, useMe, type Me } from "@/lib/auth";
import { changedOverrides, cppError, timeZones } from "@rp/shared/settings";
import { useSavedTheme, type ThemeChoice } from "@/lib/theme";
import { useHydrated } from "@/lib/use-hydrated";

type Valuation = components["schemas"]["ProgramValuation"];
type Preferences = components["schemas"]["NotificationPreferences"];
type ReminderKind = keyof Preferences;

const VALUATIONS_KEY = ["me", "valuations"] as const;
export const PREFERENCES_KEY = ["me", "notification-preferences"] as const;

const REMINDERS: { kind: ReminderKind; label: string; detail: string }[] = [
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
    detail: "30 days before a card's annual fee, so you can decide whether to keep it.",
  },
  {
    kind: "rotating_activation",
    label: "Rotating categories to activate",
    detail: "When a quarter's categories open, and a week before the activation deadline.",
  },
];

const THEMES: { value: ThemeChoice; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];

function Appearance() {
  const { theme, choose, error } = useSavedTheme();
  const me = useMe();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Appearance</CardTitle>
        <CardDescription>
          {me.data
            ? "Saved to your account, so it follows you to other devices."
            : "Saved in this browser."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div role="radiogroup" aria-label="Theme" className="flex flex-wrap gap-2">
          {THEMES.map(({ value, label, icon: Icon }) => (
            <Button
              key={value}
              role="radio"
              aria-checked={theme === value}
              variant={theme === value ? "default" : "outline"}
              onClick={() => {
                choose(value);
              }}
            >
              <Icon className="size-4" aria-hidden /> {label}
            </Button>
          ))}
        </div>
        {error ? (
          <p role="alert" className="mt-2 text-sm text-destructive">
            {errorMessage(error)}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function TimeZone({ me }: { me: Me }) {
  const queryClient = useQueryClient();
  const [zone, setZone] = useState(me.timezone);
  const device = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const save = useMutation({
    mutationFn: (timezone: string) => unwrap(api.PATCH("/api/v1/me", { body: { timezone } })),
    onSuccess: async (data) => {
      queryClient.setQueryData(ME_QUERY_KEY, data);
      // "Today" moves with the time zone: dashboards, best-card and recurring bills.
      await queryClient.invalidateQueries({ queryKey: ["transactions"] });
    },
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Time zone</CardTitle>
        <CardDescription>
          Decides what &quot;today&quot; is: new spending, recurring bills, the dashboard&apos;s
          default period and best-card lookups.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="settings-timezone">Time zone</Label>
          <select
            id="settings-timezone"
            className={SELECT_CLASS}
            value={zone}
            onChange={(e) => {
              setZone(e.target.value);
            }}
          >
            {timeZones(zone).map((z) => (
              <option key={z} value={z}>
                {z.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            disabled={save.isPending || zone === me.timezone}
            onClick={() => {
              save.mutate(zone);
            }}
          >
            Save
          </Button>
          {device !== zone ? (
            <Button
              variant="outline"
              onClick={() => {
                setZone(device);
              }}
            >
              Use this device&apos;s ({device.replaceAll("_", " ")})
            </Button>
          ) : null}
          {save.isSuccess && zone === me.timezone ? (
            <span role="status" className="text-sm">
              Saved.
            </span>
          ) : null}
        </div>
        {save.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {errorMessage(save.error)}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

/** Which reminders you get: in the app's notices, and on your phone (Rewards Planner app). */
function Reminders() {
  const queryClient = useQueryClient();
  const prefs = useQuery({
    queryKey: PREFERENCES_KEY,
    queryFn: () => unwrap(api.GET("/api/v1/me/notification-preferences")),
  });
  const save = useMutation({
    mutationFn: (change: Partial<Preferences>) =>
      unwrap(api.PUT("/api/v1/me/notification-preferences", { body: change })),
    onSuccess: (data) => {
      queryClient.setQueryData(PREFERENCES_KEY, data);
    },
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Reminders</CardTitle>
        <CardDescription>
          Shown with your notices (the bell) and, on your phone, as notifications.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-1">
        {prefs.isPending ? (
          <LoadingBlock label="Loading your reminders" />
        ) : prefs.isError ? (
          <ErrorBlock onRetry={() => void prefs.refetch()} retrying={prefs.isFetching}>
            {errorMessage(prefs.error)}
          </ErrorBlock>
        ) : (
          REMINDERS.map(({ kind, label, detail }) => (
            <label
              key={kind}
              className="flex min-h-11 items-start gap-3 rounded-lg p-2 text-sm hover:bg-muted/60"
            >
              <input
                type="checkbox"
                role="switch"
                className="mt-1 size-4 accent-primary"
                checked={prefs.data[kind]}
                disabled={save.isPending}
                onChange={(e) => {
                  save.mutate({ [kind]: e.target.checked });
                }}
              />
              <span className="flex flex-col gap-0.5">
                <span className="font-medium">{label}</span>
                <span className="text-muted-foreground">{detail}</span>
              </span>
            </label>
          ))
        )}
        {save.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {errorMessage(save.error)}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function ValuationRowView({
  v,
  draft,
  onChange,
}: {
  v: Valuation;
  draft: string;
  onChange: (text: string) => void;
}) {
  const error = cppError(draft);
  const id = `cpp-${v.slug}`;
  return (
    <li className="grid gap-2 border-b py-3 text-sm last:border-b-0 sm:grid-cols-[1fr_9rem]">
      <span>
        <Label htmlFor={id} className="font-medium">
          {v.name}
        </Label>
        <span className="block text-xs text-muted-foreground">
          Our default: {v.default_cpp}¢{v.default_source ? ` (${v.default_source})` : ""}
          {v.override_cpp !== null ? (
            <>
              {" · "}
              <Badge variant="secondary">Yours: {v.override_cpp}¢</Badge>
            </>
          ) : null}
        </span>
      </span>
      <span className="flex flex-col gap-1">
        <Input
          id={id}
          inputMode="decimal"
          placeholder={v.default_cpp}
          value={draft}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(e) => {
            onChange(e.target.value);
          }}
        />
        {error ? (
          <span id={`${id}-error`} className="text-xs text-destructive">
            {error}
          </span>
        ) : null}
      </span>
    </li>
  );
}

function PointValues() {
  const queryClient = useQueryClient();
  const values = useQuery({
    queryKey: VALUATIONS_KEY,
    queryFn: () => unwrap(api.GET("/api/v1/me/valuations")),
  });
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (overrides: Record<string, string | null>) =>
      unwrap(api.PUT("/api/v1/me/valuations", { body: { overrides } })),
    onSuccess: async (data) => {
      queryClient.setQueryData(VALUATIONS_KEY, data);
      setDrafts({});
      // Every reward value depends on these.
      await queryClient.invalidateQueries({ queryKey: ["transactions"] });
    },
  });

  if (values.isError) {
    return (
      <p role="alert" className="text-destructive">
        {errorMessage(values.error)}
      </p>
    );
  }
  const programs = values.data?.programs ?? [];
  const editable = programs.filter((p) => p.kind !== "cash");
  const draftFor = (v: Valuation) => drafts[v.slug] ?? v.override_cpp ?? "";
  const changes = changedOverrides(editable, drafts);
  const invalid = editable.some((v) => cppError(draftFor(v)) !== null);
  const hasOverrides = editable.some((v) => v.override_cpp !== null);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Point values</CardTitle>
        <CardDescription>
          Cents per point used for every reward value. Leave a box empty to use our default (the
          median of The Points Guy, Upgraded Points and Frequent Miler). Cash back is always 1¢.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {!values.data ? (
          <LoadingBlock rows={4} label="Loading point values" />
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!invalid && Object.keys(changes).length > 0) save.mutate(changes);
            }}
          >
            <ul>
              {editable.map((v) => (
                <ValuationRowView
                  key={v.slug}
                  v={v}
                  draft={draftFor(v)}
                  onChange={(text) => {
                    setDrafts((d) => ({ ...d, [v.slug]: text }));
                  }}
                />
              ))}
            </ul>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button
                type="submit"
                disabled={save.isPending || invalid || Object.keys(changes).length === 0}
              >
                Save point values
              </Button>
              {hasOverrides ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={save.isPending}
                  onClick={() => {
                    save.mutate(
                      Object.fromEntries(
                        editable.filter((v) => v.override_cpp !== null).map((v) => [v.slug, null]),
                      ),
                    );
                  }}
                >
                  Reset all to defaults
                </Button>
              ) : null}
              {save.isSuccess && Object.keys(changes).length === 0 ? (
                <span role="status" className="text-sm">
                  Saved.
                </span>
              ) : null}
            </div>
            {save.isError ? (
              <p role="alert" className="mt-2 text-sm text-destructive">
                {errorMessage(save.error)}
              </p>
            ) : null}
          </form>
        )}
      </CardContent>
    </Card>
  );
}

const SETTINGS_TABS = ["general", "points", "household"] as const;

function SignedOut({ what }: { what: string }) {
  return (
    <InlineNotice
      tone="info"
      action={
        <Button asChild variant="outline" size="sm">
          <Link href="/login">Sign in</Link>
        </Button>
      }
    >
      Sign in to {what}.
    </InlineNotice>
  );
}

export function SettingsPanel() {
  const me = useMe();
  // The theme, the device's time zone and an already-cached /me are only known in the
  // browser: render the server's placeholder until hydration is done, so the markup
  // matches whatever the cache holds by the time this (late) Suspense boundary hydrates.
  const hydrated = useHydrated();
  let body;
  if (!hydrated || me.isPending) {
    body = <LoadingBlock variant="panel" label="Loading your settings" />;
  } else if (me.isError) {
    body = (
      <ErrorBlock onRetry={() => void me.refetch()} retrying={me.isFetching}>
        {errorMessage(me.error)}
      </ErrorBlock>
    );
  } else {
    body = (
      <UrlTabs values={SETTINGS_TABS} defaultValue="general" className="gap-6">
        <UrlTabsList aria-label="Settings" className="max-w-full justify-start overflow-x-auto">
          <UrlTabsTrigger value="general" className="flex-none">
            General
          </UrlTabsTrigger>
          <UrlTabsTrigger value="points" className="flex-none">
            Point values
          </UrlTabsTrigger>
          <UrlTabsTrigger value="household" className="flex-none">
            Household
          </UrlTabsTrigger>
        </UrlTabsList>
        <UrlTabsContent value="general">
          <div className="grid max-w-3xl gap-6">
            <Appearance />
            {me.data ? <TimeZone me={me.data} /> : <SignedOut what="set your time zone" />}
            {me.data ? <Reminders /> : null}
          </div>
        </UrlTabsContent>
        <UrlTabsContent value="points">
          <div className="max-w-3xl">
            {me.data ? <PointValues /> : <SignedOut what="set your point values" />}
          </div>
        </UrlTabsContent>
        <UrlTabsContent value="household">
          {me.data ? (
            <Section
              title="Household"
              description="Each member has their own cards, new-card count and plan. Points pool across members only where the issuer allows it."
            >
              <HouseholdPanel />
            </Section>
          ) : (
            <SignedOut what="manage your household" />
          )}
        </UrlTabsContent>
      </UrlTabs>
    );
  }
  return (
    <>
      <PageHeader
        title="Settings"
        description="How the app looks, what day it is for you, your reminders, what your points are worth, and who's in your household."
      />
      {body}
    </>
  );
}
