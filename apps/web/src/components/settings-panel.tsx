"use client";

import { unwrap, type components } from "@rp/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Monitor, Moon, Sun } from "lucide-react";
import { useState } from "react";

import { SELECT_CLASS } from "@/components/spending-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { errorMessage, ME_QUERY_KEY, useMe, type Me } from "@/lib/auth";
import { changedOverrides, cppError, timeZones } from "@/lib/settings";
import { useSavedTheme, type ThemeChoice } from "@/lib/theme";

type Valuation = components["schemas"]["ProgramValuation"];

const VALUATIONS_KEY = ["me", "valuations"] as const;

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
          <Skeleton className="h-48 w-full" />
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

export function SettingsPanel() {
  const me = useMe();
  if (me.isPending) return <Skeleton className="h-64 w-full" />;
  if (me.isError) {
    return (
      <p role="alert" className="text-destructive">
        {errorMessage(me.error)}
      </p>
    );
  }
  return (
    <div className="grid gap-6 lg:grid-cols-[2fr_3fr]">
      <div className="flex flex-col gap-6">
        <Appearance />
        {me.data ? (
          <TimeZone me={me.data} />
        ) : (
          <p className="text-sm text-muted-foreground">Sign in to set your time zone.</p>
        )}
      </div>
      {me.data ? (
        <PointValues />
      ) : (
        <p className="text-sm text-muted-foreground">Sign in to set your point values.</p>
      )}
    </div>
  );
}
