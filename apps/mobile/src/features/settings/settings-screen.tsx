/**
 * Settings (a modal with its own stack): your account, then drill-in rows like iOS
 * Settings: Notifications, Notices, Point values, Household, the data credits, legal text
 * and the changelog. About sits at the bottom.
 */
import { unwrap } from "@rp/api-client";
import { NOT_FINANCIAL_ADVICE } from "@rp/shared/disclaimers";
import { useMutation, useQuery } from "@tanstack/react-query";
import Constants from "expo-constants";
import { useRouter, type Href } from "expo-router";
import { Alert, PlatformColor, Platform, StyleSheet, View } from "react-native";

import { useNotices } from "@/features/settings/notices";
import { usePermission } from "@/features/notifications/permission";
import { cancelOurs } from "@/features/notifications/scheduler";
import { api, API_URL } from "@/lib/api";
import { APPEARANCE_OPTIONS, setAppearance, useAppearance } from "@/lib/appearance";
import { ME_KEY } from "@/lib/keys";
import { useSession } from "@/lib/session";
import { Badge } from "@/ui/badge";
import { haptic } from "@/ui/haptics";
import { Row, Section } from "@/ui/list";
import { Screen } from "@/ui/screen";
import { Segmented } from "@/ui/segmented";
import { ErrorState, errorMessage, Loading } from "@/ui/states";
import { Txt } from "@/ui/text";
import { SPACE, useTheme } from "@/ui/theme";

/** iOS Settings-style icon tiles: system colors on iOS, close equivalents elsewhere. */
const tile = (ios: string, fallback: string) =>
  Platform.OS === "ios" ? PlatformColor(ios) : fallback;

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? [parts[0], parts.at(-1)] : [parts[0]];
  return (
    letters
      .map((p) => p?.[0] ?? "")
      .join("")
      .toUpperCase() || "?"
  );
}

function Account() {
  const session = useSession();
  const { colors } = useTheme();
  const accounts = session.authMode === "accounts";
  const me = useQuery({ queryKey: ME_KEY, queryFn: () => unwrap(api.GET("/api/v1/me")) });
  const mfa = useQuery({
    queryKey: ["auth", "mfa"],
    queryFn: () => unwrap(api.GET("/api/v1/auth/mfa")),
    enabled: accounts,
  });
  const signOut = useMutation({
    mutationFn: async () => {
      // Revoke this phone's token on the server; sign out locally even if that fails.
      await api.POST("/api/v1/auth/logout").catch(() => undefined);
      await cancelOurs().catch(() => undefined);
      await session.signOut();
    },
  });
  if (me.isPending) return <Loading label="Loading your account" />;
  if (me.isError) return <ErrorState error={me.error} onRetry={() => void me.refetch()} />;
  const user = me.data;
  return (
    <Section
      title="Account"
      footer={
        accounts
          ? "Change your password, email or two-factor authentication on the website."
          : "Local development mode: everyone on this server is the same built-in user."
      }
    >
      <Row
        leading={
          <View style={[styles.avatar, { backgroundColor: colors.tint }]}>
            <Txt variant="headline" style={{ color: colors.onTint }}>
              {initials(user.display_name)}
            </Txt>
          </View>
        }
        title={
          <Txt variant="headline" numberOfLines={1}>
            {user.display_name}
          </Txt>
        }
        subtitle={user.email ?? (accounts ? undefined : "Local development user")}
      />
      <Row
        title="Sign-in"
        detail={accounts ? "Email and password" : "Local (development)"}
        accessibilityLabel={`Sign-in: ${accounts ? "email and password" : "local development"}`}
      />
      {accounts ? (
        <Row
          title="Two-factor authentication"
          subtitle="Manage on the website"
          detail={mfa.data ? (mfa.data.enabled ? "On" : "Off") : mfa.isError ? "—" : "…"}
          accessibilityLabel={`Two-factor authentication: ${
            mfa.data ? (mfa.data.enabled ? "on" : "off") : "unknown"
          }. Manage on the website.`}
        />
      ) : null}
      {accounts ? (
        <Row
          title={signOut.isPending ? "Signing out…" : "Sign Out"}
          destructive
          disabled={signOut.isPending}
          onPress={() => {
            Alert.alert("Sign out?", "Reminders on this phone stop until you sign in again.", [
              { text: "Cancel", style: "cancel" },
              {
                text: "Sign Out",
                style: "destructive",
                onPress: () => {
                  signOut.mutate();
                },
              },
            ]);
          }}
        />
      ) : null}
    </Section>
  );
}

function notificationsDetail(state: ReturnType<typeof usePermission>["state"]): string {
  if (state === "granted") return "On";
  if (state === "denied") return "Off";
  if (state === "undetermined") return "Not set up";
  return "";
}

function About() {
  const health = useQuery({
    queryKey: ["health"],
    queryFn: () => unwrap(api.GET("/api/v1/health")),
    enabled: __DEV__,
  });
  const version = Constants.expoConfig?.version ?? "dev";
  return (
    <Section title="About" footer={NOT_FINANCIAL_ADVICE}>
      <Row title="Version" detail={version} />
      {__DEV__ ? <Row title="API" subtitle={API_URL} /> : null}
      {__DEV__ ? (
        <Row
          title="API status"
          detail={
            health.isPending ? (
              "Checking…"
            ) : health.isError ? (
              <Badge label="Unreachable" tone="destructive" />
            ) : health.data.status === "ok" ? (
              <Badge label={`OK · ${health.data.version}`} tone="success" />
            ) : (
              <Badge label="Degraded" tone="warning" />
            )
          }
          accessibilityLabel={
            health.isError
              ? `API unreachable: ${errorMessage(health.error)}`
              : `API status ${health.data?.status ?? "checking"}`
          }
        />
      ) : null}
    </Section>
  );
}

function AppearanceSection() {
  const choice = useAppearance();
  return (
    <Section
      title="Appearance"
      kind="content"
      footer={choice === "system" ? "Follows your iPhone's Light or Dark setting." : undefined}
    >
      <Segmented
        label="Appearance"
        options={APPEARANCE_OPTIONS}
        value={choice}
        onChange={setAppearance}
      />
    </Section>
  );
}

export function SettingsScreen() {
  const router = useRouter();
  const permission = usePermission();
  const notices = useNotices();
  const unread = notices.data?.unread_count ?? 0;
  const go = (href: Href) => () => {
    haptic.selection();
    router.push(href);
  };
  return (
    <Screen
      onRefresh={async () => {
        await notices.refetch();
      }}
    >
      <Account />
      <AppearanceSection />
      <Section>
        <Row
          icon={{ ios: "bell.badge.fill", android: "notifications" }}
          iconColor={tile("systemRed", "#ff3b30")}
          title="Notifications"
          detail={notificationsDetail(permission.state)}
          accessory="chevron"
          onPress={go("/settings/notifications")}
        />
        <Row
          icon={{ ios: "tray.full.fill", android: "inbox" }}
          iconColor={tile("systemBlue", "#007aff")}
          title="Notices"
          detail={unread > 0 ? <Badge label={`${unread} new`} tone="tint" /> : undefined}
          accessory="chevron"
          accessibilityLabel={unread > 0 ? `Notices, ${unread} unread` : "Notices"}
          onPress={go("/settings/notices")}
        />
      </Section>
      <Section>
        <Row
          icon={{ ios: "star.circle.fill", android: "stars" }}
          iconColor={tile("systemOrange", "#ff9500")}
          title="Point values"
          accessory="chevron"
          onPress={go("/settings/points")}
        />
        <Row
          icon={{ ios: "person.2.fill", android: "group" }}
          iconColor={tile("systemGreen", "#34c759")}
          title="Household"
          accessory="chevron"
          onPress={go("/settings/household")}
        />
      </Section>
      <Section>
        <Row
          icon={{ ios: "doc.text.magnifyingglass", android: "description" }}
          iconColor={tile("systemGray", "#8e8e93")}
          title="Data sources & credits"
          accessory="chevron"
          onPress={go("/settings/sources")}
        />
        <Row
          icon={{ ios: "checkmark.shield.fill", android: "policy" }}
          iconColor={tile("systemGray", "#8e8e93")}
          title="Disclaimers & legal"
          accessory="chevron"
          onPress={go("/settings/legal")}
        />
        <Row
          icon={{ ios: "clock.arrow.circlepath", android: "history" }}
          iconColor={tile("systemGray", "#8e8e93")}
          title="Card data changelog"
          accessory="chevron"
          onPress={go("/settings/changelog")}
        />
      </Section>
      <About />
    </Screen>
  );
}

const styles = StyleSheet.create({
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    marginVertical: SPACE.xs,
  },
});
