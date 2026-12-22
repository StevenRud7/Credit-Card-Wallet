/** Loading, empty and error states, and a helper that picks between them for a query. */
import { ApiError } from "@rp/api-client";
import type { UseQueryResult } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";

import { API_URL } from "@/lib/api";
import { Button } from "@/ui/button";
import { Icon, type IconName } from "@/ui/icon";
import { Txt } from "@/ui/text";
import { SPACE, useTheme } from "@/ui/theme";

/** A plain-language message for any API or network failure. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 429) return "Too many attempts. Wait a few minutes and try again.";
    if (error.status === 401) return "You've been signed out. Sign in again.";
    return error.problem?.detail ?? error.message;
  }
  if (error instanceof TypeError) {
    return __DEV__
      ? `Can't reach the server at ${API_URL}. Is the API running, and is your phone on the same Wi-Fi?`
      : "Can't reach the server. Check your connection and try again.";
  }
  return "Something went wrong. Try again.";
}

export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <View style={styles.center} accessible accessibilityLabel={label}>
      <ActivityIndicator />
    </View>
  );
}

/** ContentUnavailableView-style: an icon, a title, a sentence, and the next step. */
export function EmptyState({
  icon,
  title,
  message,
  action,
}: {
  icon: IconName;
  title: string;
  message?: string;
  action?: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.empty}>
      <Icon name={icon} size={40} color={colors.secondaryLabel} weight="regular" />
      <Txt variant="title3" center>
        {title}
      </Txt>
      {message ? (
        <Txt variant="subheadline" color="secondaryLabel" center>
          {message}
        </Txt>
      ) : null}
      {action ? <View style={styles.action}>{action}</View> : null}
    </View>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <EmptyState
      icon={{ ios: "exclamationmark.triangle", android: "warning" }}
      title="Couldn't load this"
      message={errorMessage(error)}
      action={onRetry ? <Button title="Try again" variant="tinted" onPress={onRetry} /> : null}
    />
  );
}

/** Render a query: spinner, error with retry, or the data. */
export function QueryView<T>({
  query,
  children,
}: {
  query: UseQueryResult<T>;
  children: (data: T) => ReactNode;
}) {
  if (query.isPending) return <Loading />;
  if (query.isError) {
    return (
      <ErrorState
        error={query.error}
        onRetry={() => {
          void query.refetch();
        }}
      />
    );
  }
  return <>{children(query.data)}</>;
}

const styles = StyleSheet.create({
  center: { paddingVertical: SPACE.section * 2, alignItems: "center" },
  empty: {
    alignItems: "center",
    gap: SPACE.sm,
    paddingVertical: SPACE.section * 1.5,
    paddingHorizontal: SPACE.xxl,
  },
  action: { marginTop: SPACE.md },
});
