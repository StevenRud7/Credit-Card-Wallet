/**
 * Settings > Notifications.
 * - Permission: explain what reminders are, then ask ("Turn On Reminders"); never at launch.
 *   If notifications are off in iOS Settings, say so and offer "Open iOS Settings".
 * - "Remind me about": one switch per kind, saved to your account (the web shares them;
 *   they also decide which reminders reach your notices).
 * - Coming up: the next reminders this phone will deliver (9:00 AM on the day).
 * - Dev builds: "Send a test reminder" delivers one in 5 seconds.
 */
import { formatDate } from "@rp/shared/format";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { useState } from "react";
import { Linking, StyleSheet, Switch, View } from "react-native";

import { usePermission } from "@/features/notifications/permission";
import {
  KINDS,
  REMINDERS_KEY,
  usePreferences,
  useSetPreference,
} from "@/features/notifications/preferences";
import { countOurs, sendTestReminder } from "@/features/notifications/scheduler";
import {
  HORIZON_DAYS,
  refreshReminders,
  remindersQuery,
} from "@/features/notifications/use-reminder-scheduling";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";
import { haptic } from "@/ui/haptics";
import { Icon } from "@/ui/icon";
import { Row, Section } from "@/ui/list";
import { Screen } from "@/ui/screen";
import { ErrorState, errorMessage, Loading } from "@/ui/states";
import { Txt } from "@/ui/text";
import { SPACE, useTheme } from "@/ui/theme";

const SCHEDULED_KEY = ["notifications", "scheduled"] as const;

function TurnOn({ onTurnOn, busy }: { onTurnOn: () => void; busy: boolean }) {
  const { colors } = useTheme();
  return (
    <Section kind="content">
      <View style={styles.hero}>
        <Icon
          name={{ ios: "bell.badge", android: "notifications" }}
          size={40}
          color={colors.tint}
        />
        <Txt variant="title3" center>
          Get reminded before it&apos;s too late
        </Txt>
        <Txt variant="subheadline" color="secondaryLabel" center>
          A heads-up before a sign-up bonus deadline, when a credit is about to reset unused, when
          an annual fee is coming, and when rotating categories need activating. They arrive at 9:00
          AM and name only the card.
        </Txt>
      </View>
      <Button title="Turn On Reminders" block loading={busy} onPress={onTurnOn} />
    </Section>
  );
}

function Denied() {
  return (
    <Section
      title="Permission"
      footer="Notifications for this app are off in iOS Settings. Turn on Allow Notifications there, then come back."
    >
      <Row
        icon={{ ios: "bell.slash.fill", android: "notifications_off" }}
        title="Notifications are off"
        detail={<Badge label="Off" tone="warning" />}
      />
      <Row
        title="Open iOS Settings"
        onPress={() => {
          void Linking.openSettings();
        }}
      />
    </Section>
  );
}

function Kinds() {
  const prefs = usePreferences();
  const save = useSetPreference();
  if (prefs.isPending) return <Loading label="Loading your reminder settings" />;
  if (prefs.isError) return <ErrorState error={prefs.error} onRetry={() => void prefs.refetch()} />;
  return (
    <Section
      title="Remind me about"
      footer={
        save.isError
          ? `Couldn't save: ${errorMessage(save.error)}`
          : "Saved to your account, so the website uses the same choices. They also decide which reminders show in Notices."
      }
    >
      {KINDS.map(({ kind, label, detail }) => (
        <Row
          key={kind}
          title={label}
          subtitle={detail}
          accessory={
            <Switch
              value={prefs.data[kind]}
              accessibilityLabel={label}
              accessibilityHint={detail}
              onValueChange={(on) => {
                haptic.selection();
                save.mutate({ [kind]: on });
              }}
            />
          }
        />
      ))}
    </Section>
  );
}

function ComingUp({ granted }: { granted: boolean }) {
  const reminders = useQuery(remindersQuery);
  const scheduled = useQuery({ queryKey: SCHEDULED_KEY, queryFn: countOurs, enabled: granted });
  const [sent, setSent] = useState(false);
  if (reminders.isPending) return <Loading label="Loading your upcoming reminders" />;
  if (reminders.isError) return null; // the switches above still work offline
  const items = reminders.data.reminders;
  const footer = granted
    ? `${scheduled.data ?? 0} scheduled on this phone for the next ${HORIZON_DAYS} days.`
    : "Turn on reminders to get these on this phone.";
  return (
    <>
      <Section title="Coming up" footer={footer}>
        {items.length === 0 ? (
          <Row
            title="Nothing in the next 60 days"
            subtitle="We'll remind you when something's due."
          />
        ) : (
          items
            .slice(0, 5)
            .map((r) => (
              <Row
                key={r.dedupe_key}
                title={r.title}
                subtitle={`${r.card.name} · ${formatDate(r.notify_on)}`}
              />
            ))
        )}
      </Section>
      {__DEV__ && granted ? (
        <Section footer="Development builds only. Lock the phone or go to the Home Screen to see the banner, then tap it.">
          <Row
            title={sent ? "Test reminder on its way (5 s)" : "Send a Test Reminder"}
            onPress={() => {
              haptic.tap();
              setSent(true);
              void sendTestReminder(items[0]).finally(() => {
                setTimeout(() => {
                  setSent(false);
                }, 5000);
              });
            }}
          />
        </Section>
      ) : null}
    </>
  );
}

export function NotificationsScreen() {
  const permission = usePermission();
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const granted = permission.state === "granted";
  return (
    <Screen
      onRefresh={() =>
        Promise.all([
          queryClient.invalidateQueries({ queryKey: REMINDERS_KEY }),
          queryClient.invalidateQueries({ queryKey: SCHEDULED_KEY }),
        ])
      }
    >
      <Stack.Screen options={{ title: "Notifications" }} />
      {permission.state === undefined ? (
        <Loading />
      ) : permission.state === "undetermined" ? (
        <TurnOn
          busy={asking}
          onTurnOn={() => {
            setAsking(true);
            void permission
              .request()
              .then(async (state) => {
                if (state === "granted") {
                  haptic.success();
                  await refreshReminders(queryClient);
                  await queryClient.invalidateQueries({ queryKey: SCHEDULED_KEY });
                }
              })
              .finally(() => {
                setAsking(false);
              });
          }}
        />
      ) : permission.state === "denied" ? (
        <Denied />
      ) : permission.state === "granted" ? (
        <Section title="Permission">
          <Row
            icon={{ ios: "bell.fill", android: "notifications_active" }}
            title="Reminders are on"
            subtitle="Delivered at 9:00 AM on the day"
            detail={<Badge label="On" tone="success" />}
          />
        </Section>
      ) : (
        <Section footer="Notifications aren't available here.">
          <Row title="Reminders unavailable" />
        </Section>
      )}
      <Kinds />
      <ComingUp granted={granted} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: "center", gap: SPACE.sm, paddingVertical: SPACE.sm },
});
