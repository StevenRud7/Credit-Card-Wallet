/**
 * A jest stand-in for expo-notifications (tests only):
 *   jest.mock("expo-notifications", () => jest.requireActual("@/features/notifications/notifications-mock").module);
 * `permission(...)` builds a permission response; `scheduled` holds what's "pending".
 */
interface Pending {
  identifier: string;
  content: { title?: string; body?: string; data?: Record<string, unknown> };
  trigger: unknown;
}

export const scheduled: Pending[] = [];

export function permission(status: "granted" | "denied" | "undetermined", canAskAgain = true) {
  return {
    status,
    granted: status === "granted",
    canAskAgain,
    expires: "never",
    ios: { status: status === "granted" ? 2 : status === "denied" ? 1 : 0 },
  };
}

let counter = 0;

export const module = {
  DEFAULT_ACTION_IDENTIFIER: "expo.modules.notifications.actions.DEFAULT",
  SchedulableTriggerInputTypes: { DATE: "date", TIME_INTERVAL: "timeInterval" },
  IosAuthorizationStatus: { NOT_DETERMINED: 0, DENIED: 1, AUTHORIZED: 2, PROVISIONAL: 3 },
  getPermissionsAsync: jest.fn(() => Promise.resolve(permission("granted"))),
  requestPermissionsAsync: jest.fn(() => Promise.resolve(permission("granted"))),
  getAllScheduledNotificationsAsync: jest.fn(() => Promise.resolve([...scheduled])),
  cancelScheduledNotificationAsync: jest.fn((id: string) => {
    const i = scheduled.findIndex((p) => p.identifier === id);
    if (i >= 0) scheduled.splice(i, 1);
    return Promise.resolve();
  }),
  scheduleNotificationAsync: jest.fn(
    (request: { identifier?: string; content: Pending["content"]; trigger: unknown }) => {
      counter += 1;
      const identifier = request.identifier ?? `auto-${counter}`;
      scheduled.push({ identifier, content: request.content, trigger: request.trigger });
      return Promise.resolve(identifier);
    },
  ),
  setNotificationHandler: jest.fn(),
  useLastNotificationResponse: jest.fn(() => null),
  clearLastNotificationResponse: jest.fn(),
};

export function resetNotifications(): void {
  scheduled.length = 0;
  counter = 0;
  for (const fn of Object.values(module)) {
    if (typeof fn === "function" && "mockClear" in fn) (fn as jest.Mock).mockClear();
  }
  module.getPermissionsAsync.mockImplementation(() => Promise.resolve(permission("granted")));
  module.requestPermissionsAsync.mockImplementation(() => Promise.resolve(permission("granted")));
  module.useLastNotificationResponse.mockImplementation(() => null);
}
