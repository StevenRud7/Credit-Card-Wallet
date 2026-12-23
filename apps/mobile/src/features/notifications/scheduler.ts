/**
 * Reminders as local notifications. The server works out the reminders (GET /reminders);
 * the phone schedules them. No push service is involved, so this works in Expo Go.
 *
 * - Each reminder fires at 9:00 local time on its `notify_on` day; past ones are skipped.
 * - At most 60 are scheduled, soonest first (iOS keeps only 64 pending per app).
 * - Every notification we schedule carries `data.source = SOURCE`, and a re-sync cancels
 *   only those, never anything else the app (or Expo Go) has scheduled.
 */
import type { components } from "@rp/api-client";
import * as Notifications from "expo-notifications";

export type Reminder = components["schemas"]["ReminderOut"];

export const SOURCE = "rewards-planner-reminder";
export const MAX_SCHEDULED = 60;
export const NOTIFY_HOUR = 9;

export interface ReminderData extends Record<string, unknown> {
  source: typeof SOURCE;
  href: string;
  kind: string;
  dedupeKey: string;
}

export interface Planned {
  identifier: string;
  date: Date;
  title: string;
  body: string;
  data: ReminderData;
}

/** 9:00 in the phone's time zone on an ISO calendar date ("2026-12-24"). */
export function triggerDate(isoDate: string): Date {
  const [y = 1970, m = 1, d = 1] = isoDate.split("-").map(Number);
  return new Date(y, m - 1, d, NOTIFY_HOUR, 0, 0, 0);
}

/** The notifications to schedule: future ones only, soonest first, capped, one per key. */
export function plan(reminders: readonly Reminder[], now: Date): Planned[] {
  const seen = new Set<string>();
  const out: Planned[] = [];
  for (const r of reminders) {
    if (seen.has(r.dedupe_key)) continue;
    const date = triggerDate(r.notify_on);
    if (date.getTime() <= now.getTime()) continue;
    seen.add(r.dedupe_key);
    out.push({
      identifier: `${SOURCE}:${r.dedupe_key}`,
      date,
      title: r.title,
      body: r.body,
      data: { source: SOURCE, href: r.href, kind: r.kind, dedupeKey: r.dedupe_key },
    });
  }
  out.sort((a, b) => a.date.getTime() - b.date.getTime());
  return out.slice(0, MAX_SCHEDULED);
}

export function isOurs(request: Pick<Notifications.NotificationRequest, "content">): boolean {
  return request.content.data?.source === SOURCE;
}

/** The href a tapped notification should open, if it's one of ours. */
export function hrefOf(content: Pick<Notifications.NotificationContent, "data">): string | null {
  const data = content.data;
  if (data?.source !== SOURCE || typeof data.href !== "string") return null;
  return data.href;
}

/** Cancel every notification this app scheduled (and only those). Returns how many. */
export async function cancelOurs(): Promise<number> {
  const pending = await Notifications.getAllScheduledNotificationsAsync();
  const ours = pending.filter(isOurs);
  await Promise.all(ours.map((r) => Notifications.cancelScheduledNotificationAsync(r.identifier)));
  return ours.length;
}

/** How many of our reminders are waiting to be delivered. */
export async function countOurs(): Promise<number> {
  const pending = await Notifications.getAllScheduledNotificationsAsync();
  return pending.filter(isOurs).length;
}

/** Replace our scheduled reminders with these. */
export async function syncReminders(
  reminders: readonly Reminder[],
  now: Date = new Date(),
): Promise<{ cancelled: number; scheduled: number }> {
  const cancelled = await cancelOurs();
  const planned = plan(reminders, now);
  for (const p of planned) {
    await Notifications.scheduleNotificationAsync({
      identifier: p.identifier,
      content: { title: p.title, body: p.body, data: p.data, sound: "default" },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: p.date },
    });
  }
  return { cancelled, scheduled: planned.length };
}

/** Dev builds: deliver one reminder in a few seconds, to try the banner and the tap. */
export async function sendTestReminder(sample: Reminder | undefined, seconds = 5): Promise<void> {
  await Notifications.scheduleNotificationAsync({
    content: {
      title: sample?.title ?? "Test reminder",
      body: sample?.body ?? "This is how reminders look. Tap to open your cards.",
      data: {
        source: SOURCE,
        href: sample?.href ?? "/wallet",
        kind: sample?.kind ?? "test",
        dedupeKey: "test",
      } satisfies ReminderData,
      sound: "default",
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds },
  });
}
