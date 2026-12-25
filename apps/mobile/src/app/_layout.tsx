import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DarkTheme, DefaultTheme, SplashScreen, Stack, ThemeProvider } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";

import { Connecting, ConnectionProblem } from "@/components/connection-problem";
import {
  configureNotificationHandler,
  useReminderLinks,
  useReminderScheduling,
} from "@/features/notifications/use-reminder-scheduling";
import { restoreAppearance } from "@/lib/appearance";
import { SessionProvider, useSession } from "@/lib/session";
import { useTheme } from "@/ui/theme";

void SplashScreen.preventAutoHideAsync();
configureNotificationHandler();
// Light or Dark chosen in Settings: applied while the splash screen still shows.
void restoreAppearance();

/** Sheets: grabber, swipe to dismiss, medium and large heights (HIG "Sheets"). */
const SHEET = {
  presentation: "formSheet" as const,
  sheetGrabberVisible: true,
  sheetAllowedDetents: [0.6, 1],
  headerShown: true,
};

function RootStack() {
  const session = useSession();
  const { colors } = useTheme();
  // Reminders: schedule them as local notifications; open a tapped one's screen.
  useReminderScheduling();
  useReminderLinks();
  useEffect(() => {
    if (session.state !== "loading") void SplashScreen.hideAsync();
  }, [session.state]);
  if (session.state === "loading") return <Connecting />;
  if (session.state === "unreachable")
    return <ConnectionProblem onRetry={session.retry} problem={session.problem} />;
  const signedIn = session.state === "signed-in";
  return (
    <Stack
      screenOptions={{
        contentStyle: { backgroundColor: colors.background },
        headerBackButtonDisplayMode: "minimal",
      }}
    >
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="add-card" options={{ ...SHEET, title: "Add a card" }} />
        <Stack.Screen name="add-spending" options={{ ...SHEET, title: "Log spending" }} />
        <Stack.Screen name="settings" options={{ presentation: "modal", headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: 1, staleTime: 30_000 } },
      }),
  );
  const theme = useTheme();
  const nav = theme.dark ? DarkTheme : DefaultTheme;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider
        value={{
          ...nav,
          colors: {
            ...nav.colors,
            primary: theme.colors.tint,
            background: theme.hex.background,
            card: theme.hex.surface,
          },
        }}
      >
        <QueryClientProvider client={queryClient}>
          <SessionProvider>
            <StatusBar style="auto" />
            <RootStack />
          </SessionProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
