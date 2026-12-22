import { Stack, useRouter } from "expo-router";

import { useTheme } from "@/ui/theme";

/** Settings open as a sheet with their own stack; Done closes it. */
export default function SettingsLayout() {
  const { colors } = useTheme();
  const router = useRouter();
  return (
    <Stack
      screenOptions={{
        contentStyle: { backgroundColor: colors.background },
        headerBackButtonDisplayMode: "minimal",
      }}
    >
      <Stack.Screen name="index" options={{ title: "Settings", headerLargeTitleEnabled: true }}>
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            variant="done"
            accessibilityLabel="Done"
            icon="checkmark"
            onPress={() => {
              router.back();
            }}
          />
        </Stack.Toolbar>
      </Stack.Screen>
    </Stack>
  );
}
