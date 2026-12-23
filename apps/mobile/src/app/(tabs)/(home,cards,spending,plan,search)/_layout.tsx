/**
 * One navigation stack per tab. Tab roots get large titles; pushed screens set their own
 * small titles. On iOS the header floats over content (scroll edge effect) and its buttons
 * come from Stack.Toolbar, so they get the system's Liquid Glass.
 *
 * Shared routes (wallet/[id], card/[slug]) open inside whichever tab you're in.
 */
import { Stack } from "expo-router";
import { Platform } from "react-native";

import { useTheme } from "@/ui/theme";

const IOS_26 = Platform.OS === "ios" && Number.parseInt(Platform.Version, 10) >= 26;

export const unstable_settings = {
  home: { initialRouteName: "index" },
  cards: { initialRouteName: "cards" },
  spending: { initialRouteName: "spending" },
  plan: { initialRouteName: "plan" },
  search: { initialRouteName: "search" },
};

/** Each tab's root screen and its large title. */
const ROOTS: Record<string, { name: string; title: string }> = {
  "(home)": { name: "index", title: "Home" },
  "(cards)": { name: "cards", title: "Cards" },
  "(spending)": { name: "spending", title: "Spending" },
  "(plan)": { name: "plan", title: "Plan" },
  "(search)": { name: "search", title: "Best card" },
};

/** Sheets: grabber, swipe to dismiss, medium and large heights (as the root layout's SHEET). */
const SHEET = {
  presentation: "formSheet" as const,
  sheetGrabberVisible: true,
  sheetAllowedDetents: [0.6, 1],
  headerShown: true,
  headerTransparent: false,
};

/** Form sheets opened from inside a tab's stack, by tab. */
const SHEETS: Record<string, { name: string; title: string }[]> = {
  "(plan)": [
    { name: "planner-settings", title: "Planner settings" },
    { name: "add-application", title: "Add an application" },
  ],
  "(spending)": [
    { name: "bill", title: "Recurring bill" },
    { name: "report-purchase", title: "Report how it coded" },
  ],
  "(search)": [{ name: "report-merchant", title: "Report how it coded" }],
};

export default function TabStackLayout({ segment }: { segment: string }) {
  const { colors } = useTheme();
  const root = ROOTS[segment] ?? ROOTS["(home)"];
  return (
    <Stack
      screenOptions={{
        headerLargeTitleEnabled: false,
        headerTransparent: Platform.OS === "ios",
        headerBlurEffect: Platform.OS === "ios" && !IOS_26 ? "systemChromeMaterial" : undefined,
        headerShadowVisible: false,
        headerLargeTitleShadowVisible: false,
        headerBackButtonDisplayMode: "minimal",
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      {root ? (
        <Stack.Screen
          name={root.name}
          options={{ headerLargeTitleEnabled: true, title: root.title }}
        />
      ) : null}
      {(SHEETS[segment] ?? []).map((sheet) => (
        <Stack.Screen
          key={sheet.name}
          name={sheet.name}
          options={{ ...SHEET, title: sheet.title }}
        />
      ))}
    </Stack>
  );
}
