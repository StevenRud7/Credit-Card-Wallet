import { render, waitFor } from "@testing-library/react-native";

import {
  module as Notifications,
  permission,
  resetNotifications,
  scheduled,
} from "@/features/notifications/notifications-mock";
import { SOURCE, type Reminder } from "@/features/notifications/scheduler";
import {
  affectsReminders,
  useReminderLinks,
  useReminderScheduling,
} from "@/features/notifications/use-reminder-scheduling";
import { mockApi } from "@/test/api-mock";
import { Providers, testQueryClient } from "@/test/render";

jest.mock(
  "expo-notifications",
  () =>
    jest.requireActual<{ module: unknown }>("@/features/notifications/notifications-mock").module,
);

const mockSession = { state: "signed-in" };
jest.mock("@/lib/session", () => ({ useSession: () => mockSession }));

const mockNavigate = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ navigate: mockNavigate }) }));

function reminder(daysAhead: number, key = String(daysAhead)): Reminder {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return {
    kind: "annual_fee_upcoming",
    dedupe_key: `annual_fee_upcoming:${key}`,
    due_on: iso,
    notify_on: iso,
    title: "Annual fee coming up",
    body: "The $95 annual fee on your Card is due around Feb 1 (in 30 days).",
    href: "/wallet/c1?tab=fee-check",
    card: { user_card_id: "c1", slug: "card", name: "Card" },
  };
}

function Harness() {
  useReminderScheduling();
  useReminderLinks();
  return null;
}

beforeEach(() => {
  resetNotifications();
  mockNavigate.mockClear();
  mockSession.state = "signed-in";
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("useReminderScheduling", () => {
  it("schedules upcoming reminders when signed in and allowed", async () => {
    const calls = mockApi({
      "GET /api/v1/reminders": { as_of: "", days: 60, reminders: [reminder(1), reminder(3)] },
    });
    await render(
      <Providers client={testQueryClient()}>
        <Harness />
      </Providers>,
    );
    await waitFor(() => {
      expect(scheduled).toHaveLength(2);
    });
    expect(calls[0]).toMatchObject({
      method: "GET",
      path: "/api/v1/reminders",
      options: { params: { query: { days: 60 } } },
    });
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled(); // never at launch
  });

  it("caps at 60 and only replaces its own notifications", async () => {
    scheduled.push({ identifier: "other-app-thing", content: { data: {} }, trigger: null });
    scheduled.push({
      identifier: "ours-stale",
      content: { data: { source: SOURCE } },
      trigger: null,
    });
    mockApi({
      "GET /api/v1/reminders": {
        as_of: "",
        days: 60,
        reminders: Array.from({ length: 75 }, (_, i) => reminder(1 + (i % 50), `k${i}`)),
      },
    });
    await render(
      <Providers>
        <Harness />
      </Providers>,
    );
    await waitFor(() => {
      expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(60);
    });
    expect(scheduled.map((s) => s.identifier)).toContain("other-app-thing");
    expect(scheduled.map((s) => s.identifier)).not.toContain("ours-stale");
  });

  it("does nothing without permission", async () => {
    Notifications.getPermissionsAsync.mockImplementation(() =>
      Promise.resolve(permission("denied", false)),
    );
    const calls = mockApi({});
    await render(
      <Providers>
        <Harness />
      </Providers>,
    );
    await waitFor(() => {
      expect(Notifications.getPermissionsAsync).toHaveBeenCalled();
    });
    expect(calls).toHaveLength(0);
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it("keeps what's scheduled when the server can't be reached", async () => {
    scheduled.push({ identifier: "ours", content: { data: { source: SOURCE } }, trigger: null });
    mockApi({ "GET /api/v1/reminders": new Response(null, { status: 503 }) });
    await render(
      <Providers>
        <Harness />
      </Providers>,
    );
    await waitFor(() => {
      expect(Notifications.getPermissionsAsync).toHaveBeenCalled();
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(Notifications.cancelScheduledNotificationAsync).not.toHaveBeenCalled();
    expect(scheduled).toHaveLength(1);
  });

  it("cancels ours when signed out", async () => {
    mockSession.state = "signed-out";
    scheduled.push({ identifier: "ours", content: { data: { source: SOURCE } }, trigger: null });
    await render(
      <Providers>
        <Harness />
      </Providers>,
    );
    await waitFor(() => {
      expect(scheduled).toHaveLength(0);
    });
  });

  it("re-runs when wallet or spending data changes", async () => {
    mockApi({ "GET /api/v1/reminders": { as_of: "", days: 60, reminders: [reminder(2)] } });
    const client = testQueryClient();
    await render(
      <Providers client={client}>
        <Harness />
      </Providers>,
    );
    await waitFor(() => {
      expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
    });
    client.setQueryData(["wallet", "cards"], { cards: [] });
    await waitFor(
      () => {
        expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(2);
      },
      { timeout: 4000 },
    );
    expect(scheduled).toHaveLength(1);
  });

  it("only listens to queries that affect reminders", () => {
    expect(affectsReminders({ queryKey: ["wallet", "cards"] })).toBe(true);
    expect(affectsReminders({ queryKey: ["transactions", "rewards"] })).toBe(true);
    expect(affectsReminders({ queryKey: ["me", "notification-preferences"] })).toBe(true);
    expect(affectsReminders({ queryKey: ["me", "notices"] })).toBe(false);
    expect(affectsReminders({ queryKey: ["reminders", 60] })).toBe(false);
  });
});

describe("useReminderLinks", () => {
  it("opens a tapped reminder's screen (cold start included)", async () => {
    mockApi({ "GET /api/v1/reminders": { as_of: "", days: 60, reminders: [] } });
    Notifications.useLastNotificationResponse.mockImplementation(
      () =>
        ({
          actionIdentifier: Notifications.DEFAULT_ACTION_IDENTIFIER,
          notification: {
            request: {
              content: { data: { source: SOURCE, href: "/wallet/c1?tab=bonus" } },
            },
          },
        }) as never,
    );
    await render(
      <Providers>
        <Harness />
      </Providers>,
    );
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith("/wallet/c1?tab=bonus");
    });
    expect(Notifications.clearLastNotificationResponse).toHaveBeenCalled();
  });

  it("ignores notifications that aren't ours", async () => {
    mockApi({ "GET /api/v1/reminders": { as_of: "", days: 60, reminders: [] } });
    Notifications.useLastNotificationResponse.mockImplementation(
      () =>
        ({
          actionIdentifier: Notifications.DEFAULT_ACTION_IDENTIFIER,
          notification: { request: { content: { data: { href: "/x" } } } },
        }) as never,
    );
    await render(
      <Providers>
        <Harness />
      </Providers>,
    );
    await new Promise((r) => setTimeout(r, 50));
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});
