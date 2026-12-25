import { fireEvent, screen, waitFor } from "expo-router/testing-library";
import { Alert, Linking } from "react-native";

import {
  module as Notifications,
  permission,
  resetNotifications,
} from "@/features/notifications/notifications-mock";
import { HouseholdScreen } from "@/features/settings/household-screen";
import { NoticesScreen } from "@/features/settings/notices-screen";
import { NotificationsScreen } from "@/features/settings/notifications-screen";
import { PointsScreen } from "@/features/settings/points-screen";
import { SettingsScreen } from "@/features/settings/settings-screen";
import { mockApi } from "@/test/api-mock";
import { renderScreen } from "@/test/render";

jest.mock(
  "expo-notifications",
  () =>
    jest.requireActual<{ module: unknown }>("@/features/notifications/notifications-mock").module,
);

const mockSession = {
  state: "signed-in",
  authMode: "accounts",
  signOut: jest.fn(() => Promise.resolve()),
  signIn: jest.fn(),
  retry: jest.fn(),
};
jest.mock("@/lib/session", () => ({ useSession: () => mockSession }));

const prefs = {
  signup_bonus_deadline: true,
  credit_reset: true,
  annual_fee_upcoming: true,
  rotating_activation: true,
};

const me = {
  id: "u1",
  display_name: "Ada Lovelace",
  timezone: "America/New_York",
  email: "ada@example.com",
  email_verified: true,
  is_admin: false,
  auth_mode: "accounts",
  created_at: "2026-01-01T00:00:00Z",
  theme: "system",
};

function notice(id: string, read: boolean, extra: Record<string, unknown> = {}) {
  return {
    id,
    kind: "signup_bonus_deadline",
    card: { slug: "gold", name: "Gold Card" },
    changed_on: null,
    summary: "Reach the minimum spend on your Gold Card by Jan 5 to earn its sign-up bonus.",
    created_at: "2026-12-20T14:00:00Z",
    read_at: read ? "2026-12-21T10:00:00Z" : null,
    title: "Sign-up bonus: 14 days left",
    href: "/wallet/c1?tab=bonus",
    due_on: "2027-01-05",
    ...extra,
  };
}

beforeEach(() => {
  resetNotifications();
  mockSession.signOut.mockClear();
});

describe("SettingsScreen", () => {
  it("shows the account and signs out after confirming (revoking the token)", async () => {
    const calls = mockApi({
      "GET /api/v1/me": me,
      "GET /api/v1/auth/mfa": { enabled: true, pending: false, recovery_codes_left: 8 },
      "GET /api/v1/me/notices": { unread_count: 2, notices: [] },
      "GET /api/v1/health": {
        status: "ok",
        version: "0.1.0",
        app_env: "dev",
        auth_mode: "accounts",
        checks: {},
      },
      "POST /api/v1/auth/logout": null,
    });
    jest.spyOn(Alert, "alert").mockImplementation((_title, _message, buttons) => {
      buttons?.find((b) => b.style === "destructive")?.onPress?.();
    });
    await renderScreen({ index: SettingsScreen });
    expect(await screen.findByText("Ada Lovelace")).toBeTruthy();
    expect(screen.getByText("ada@example.com")).toBeTruthy();
    expect(screen.getByText("Manage on the website")).toBeTruthy();
    expect(await screen.findByText("2 new")).toBeTruthy();
    expect(screen.getByText(/Not financial advice/)).toBeTruthy();
    expect(screen.getByText("Appearance")).toBeTruthy();
    await fireEvent.press(screen.getByText("Sign Out"));
    await waitFor(() => {
      expect(mockSession.signOut).toHaveBeenCalled();
    });
    expect(calls.some((c) => c.method === "POST" && c.path === "/api/v1/auth/logout")).toBe(true);
  });
});

describe("NotificationsScreen", () => {
  it("explains first, then asks for permission and schedules", async () => {
    Notifications.getPermissionsAsync.mockImplementation(() =>
      Promise.resolve(permission("undetermined")),
    );
    mockApi({
      "GET /api/v1/me/notification-preferences": prefs,
      "GET /api/v1/reminders": { as_of: "2026-12-23", days: 60, reminders: [] },
    });
    await renderScreen({ index: NotificationsScreen });
    const turnOn = await screen.findByText("Turn On Reminders");
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
    Notifications.getPermissionsAsync.mockImplementation(() =>
      Promise.resolve(permission("granted")),
    );
    await fireEvent.press(turnOn);
    await waitFor(() => {
      expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    });
    expect(await screen.findByText("Reminders are on")).toBeTruthy();
  });

  it("syncs each switch to the API", async () => {
    const calls = mockApi({
      "GET /api/v1/me/notification-preferences": prefs,
      "PUT /api/v1/me/notification-preferences": { ...prefs, credit_reset: false },
      "GET /api/v1/reminders": {
        as_of: "2026-12-23",
        days: 60,
        reminders: [
          {
            kind: "annual_fee_upcoming",
            dedupe_key: "fee:1",
            due_on: "2027-02-01",
            notify_on: "2027-01-02",
            title: "Gold Card annual fee soon",
            body: "…",
            href: "/wallet/c1?tab=fee-check",
            card: { user_card_id: "c1", slug: "gold", name: "Gold Card" },
          },
        ],
      },
    });
    await renderScreen({ index: NotificationsScreen });
    expect(await screen.findByText("Reminders are on")).toBeTruthy();
    expect(await screen.findByText("Gold Card annual fee soon")).toBeTruthy();
    const toggle = await screen.findByLabelText("Credits about to reset");
    await fireEvent(toggle, "valueChange", false);
    await waitFor(() => {
      expect(
        calls.find((c) => c.method === "PUT" && c.path === "/api/v1/me/notification-preferences")
          ?.options,
      ).toEqual({ body: { credit_reset: false } });
    });
  });

  it("offers iOS Settings when notifications were denied", async () => {
    Notifications.getPermissionsAsync.mockImplementation(() =>
      Promise.resolve(permission("denied", false)),
    );
    const open = jest.spyOn(Linking, "openSettings").mockResolvedValue();
    mockApi({
      "GET /api/v1/me/notification-preferences": prefs,
      "GET /api/v1/reminders": { as_of: "2026-12-23", days: 60, reminders: [] },
    });
    await renderScreen({ index: NotificationsScreen });
    await fireEvent.press(await screen.findByText("Open iOS Settings"));
    expect(open).toHaveBeenCalled();
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
  });
});

describe("NoticesScreen", () => {
  it("lists notices with unread state and marks one read when opened", async () => {
    const calls = mockApi({
      "GET /api/v1/me/notices": {
        unread_count: 1,
        notices: [
          notice("n1", false),
          notice("n2", true, {
            kind: "card_data_change",
            title: null,
            href: null,
            due_on: null,
            changed_on: "2026-12-01",
            summary: "Dining rate changed to 4x.",
          }),
        ],
      },
      "POST /api/v1/me/notices/{notice_id}/read": { unread_count: 0 },
    });
    await renderScreen({ index: NoticesScreen });
    expect(await screen.findByText("1 unread")).toBeTruthy();
    expect(screen.getByText("Gold Card changed")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(/^Unread\. Sign-up bonus: 14 days left/));
    await waitFor(() => {
      expect(calls.find((c) => c.method === "POST")?.options).toEqual({
        params: { path: { notice_id: "n1" } },
      });
    });
  });

  it("says what shows up here when empty", async () => {
    mockApi({ "GET /api/v1/me/notices": { unread_count: 0, notices: [] } });
    await renderScreen({ index: NoticesScreen });
    expect(await screen.findByText("No notices yet")).toBeTruthy();
  });
});

describe("HouseholdScreen", () => {
  it("validates and adds a member", async () => {
    const calls = mockApi({
      "GET /api/v1/household/members": {
        members: [
          {
            id: "m1",
            name: "Ada",
            is_primary: true,
            open_cards: 2,
            total_cards: 3,
            new_cards_24: 1,
            next_drop_on: null,
            pooling: [],
          },
        ],
      },
      "POST /api/v1/household/members": { id: "m2", name: "Charles" },
    });
    await renderScreen({ index: HouseholdScreen });
    expect(await screen.findByText("You")).toBeTruthy();
    await fireEvent.press(screen.getByText("Add Member"));
    expect(await screen.findByText("Enter a name.")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Name"), "  Charles ");
    await fireEvent.press(screen.getByText("Add Member"));
    await waitFor(() => {
      expect(calls.find((c) => c.method === "POST")?.options).toEqual({
        body: { name: "Charles" },
      });
    });
  });
});

describe("PointsScreen", () => {
  it("shows defaults and flags invalid values", async () => {
    mockApi({
      "GET /api/v1/me/valuations": {
        programs: [
          {
            slug: "ur",
            name: "Ultimate Rewards",
            kind: "points",
            default_cpp: "1.7",
            default_source: "median",
            override_cpp: null,
            effective_cpp: "1.7",
          },
          {
            slug: "cash",
            name: "Cash back",
            kind: "cash",
            default_cpp: "1",
            default_source: null,
            override_cpp: null,
            effective_cpp: "1",
          },
        ],
      },
    });
    await renderScreen({ index: PointsScreen });
    const field = await screen.findByLabelText("Ultimate Rewards");
    expect(screen.queryByLabelText("Cash back")).toBeNull();
    await fireEvent.changeText(field, "abc");
    expect(await screen.findByText("Enter a number like 1.5")).toBeTruthy();
  });
});
