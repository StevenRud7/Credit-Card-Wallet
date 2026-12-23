import {
  module as Notifications,
  resetNotifications,
  scheduled,
} from "@/features/notifications/notifications-mock";
import {
  MAX_SCHEDULED,
  plan,
  SOURCE,
  syncReminders,
  triggerDate,
  type Reminder,
} from "@/features/notifications/scheduler";

jest.mock(
  "expo-notifications",
  () =>
    jest.requireActual<{ module: unknown }>("@/features/notifications/notifications-mock").module,
);

function reminder(notifyOn: string, key = notifyOn): Reminder {
  return {
    kind: "credit_reset",
    dedupe_key: `credit_reset:${key}`,
    due_on: notifyOn,
    notify_on: notifyOn,
    title: "Use your $10 Dining credit",
    body: "Your $10 Dining credit on your Gold Card resets on Jan 1.",
    href: "/wallet/c1?tab=credits",
    card: { user_card_id: "c1", slug: "gold", name: "Gold Card" },
  };
}

const NOW = new Date(2026, 11, 23, 12, 0, 0); // Dec 23, noon local

beforeEach(() => {
  resetNotifications();
});

describe("plan", () => {
  it("fires at 9:00 local time on the notify day", () => {
    const d = triggerDate("2026-12-24");
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()]).toEqual([
      2026, 11, 24, 9, 0,
    ]);
  });

  it("skips reminders whose 9:00 has passed, including today's", () => {
    const planned = plan(
      [reminder("2026-12-22"), reminder("2026-12-23"), reminder("2026-12-24")],
      NOW,
    );
    expect(planned.map((p) => p.data.dedupeKey)).toEqual(["credit_reset:2026-12-24"]);
    // Before 9:00 today still schedules today's.
    const early = plan([reminder("2026-12-23")], new Date(2026, 11, 23, 8, 0));
    expect(early).toHaveLength(1);
  });

  it("keeps the soonest 60 and one per dedupe key", () => {
    const many = Array.from({ length: 80 }, (_, i) => {
      const d = new Date(2027, 0, 1 + i);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      return reminder(iso);
    });
    const planned = plan([...many].reverse().concat(many.slice(0, 3)), NOW);
    expect(planned).toHaveLength(MAX_SCHEDULED);
    expect(planned[0]?.data.dedupeKey).toBe("credit_reset:2027-01-01");
    expect(new Set(planned.map((p) => p.identifier)).size).toBe(MAX_SCHEDULED);
  });
});

describe("syncReminders", () => {
  it("cancels only our notifications and schedules DATE triggers", async () => {
    scheduled.push(
      { identifier: "ours-old", content: { data: { source: SOURCE } }, trigger: null },
      { identifier: "someone-else", content: { data: { source: "other" } }, trigger: null },
      { identifier: "no-data", content: {}, trigger: null },
    );
    const result = await syncReminders([reminder("2026-12-24"), reminder("2026-12-30")], NOW);
    expect(result).toEqual({ cancelled: 1, scheduled: 2 });
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledTimes(1);
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith("ours-old");
    expect(scheduled.map((p) => p.identifier)).toEqual([
      "someone-else",
      "no-data",
      `${SOURCE}:credit_reset:2026-12-24`,
      `${SOURCE}:credit_reset:2026-12-30`,
    ]);
    const first = Notifications.scheduleNotificationAsync.mock.calls[0]?.[0];
    expect(first?.trigger).toEqual({ type: "date", date: new Date(2026, 11, 24, 9, 0, 0) });
    expect(first?.content).toMatchObject({
      title: "Use your $10 Dining credit",
      data: { source: SOURCE, href: "/wallet/c1?tab=credits", kind: "credit_reset" },
    });
  });

  it("schedules at most 60 even with more reminders", async () => {
    const many = Array.from({ length: 70 }, (_, i) => reminder("2027-02-01", `k${i}`));
    const result = await syncReminders(many, NOW);
    expect(result.scheduled).toBe(MAX_SCHEDULED);
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(MAX_SCHEDULED);
  });

  it("re-syncing replaces ours instead of adding duplicates", async () => {
    await syncReminders([reminder("2026-12-24")], NOW);
    await syncReminders([reminder("2026-12-24")], NOW);
    expect(scheduled).toHaveLength(1);
  });
});
