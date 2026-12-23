/**
 * Read-only Settings pages: data sources and their licenses (credited exactly as the API
 * returns them), the disclaimers, and the public card-data changelog.
 */
import { unwrap, type components } from "@rp/api-client";
import { formatDate } from "@rp/shared/format";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { FlatList, StyleSheet, View } from "react-native";

import { GroupedCell } from "@/features/settings/grouped-cell";
import { api } from "@/lib/api";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";
import { Row, Section } from "@/ui/list";
import { Screen } from "@/ui/screen";
import { EmptyState, ErrorState, Loading, QueryView } from "@/ui/states";
import { Txt } from "@/ui/text";
import { SPACE } from "@/ui/theme";

type Attribution = components["schemas"]["Attribution"];
type Entry = components["schemas"]["ChangelogEntryOut"];

const PAGE = 50;

function AttributionSection({ a }: { a: Attribution }) {
  return (
    <Section title={a.upstream_name} footer={a.notes ?? undefined}>
      <Row title="License" detail={a.license} />
      {a.copyright_holder ? <Row title="Copyright" subtitle={a.copyright_holder} /> : null}
      <Row
        title="What we use"
        subtitle={a.what_was_used}
        detail={a.modified ? <Badge label="Modified" /> : undefined}
      />
      <Row
        title="Source"
        subtitle={a.repo_url}
        accessory="chevron"
        accessibilityHint="Opens in the browser"
        onPress={() => {
          void WebBrowser.openBrowserAsync(a.repo_url);
        }}
      />
      {a.license_url ? (
        <Row
          title="License text"
          accessory="chevron"
          accessibilityHint="Opens in the browser"
          onPress={() => {
            if (a.license_url) void WebBrowser.openBrowserAsync(a.license_url);
          }}
        />
      ) : null}
    </Section>
  );
}

export function SourcesScreen() {
  const meta = useQuery({
    queryKey: ["meta", "attributions"],
    queryFn: () => unwrap(api.GET("/api/v1/meta/attributions")),
    staleTime: 60 * 60_000,
  });
  return (
    <Screen>
      <Stack.Screen options={{ title: "Data Sources" }} />
      <QueryView query={meta}>
        {(data) => (
          <>
            {data.attributions.length === 0 ? (
              <EmptyState
                icon={{ ios: "doc.text", android: "description" }}
                title="No third-party data"
              />
            ) : (
              data.attributions.map((a) => <AttributionSection key={a.slug} a={a} />)
            )}
            <Txt variant="footnote" color="secondaryLabel" center>
              {data.disclaimer}
            </Txt>
          </>
        )}
      </QueryView>
    </Screen>
  );
}

export function LegalScreen() {
  const text = useQuery({
    queryKey: ["meta", "disclaimers"],
    queryFn: () => unwrap(api.GET("/api/v1/meta/disclaimers")),
    staleTime: 60 * 60_000,
  });
  return (
    <Screen>
      <Stack.Screen options={{ title: "Disclaimers & Legal" }} />
      <QueryView query={text}>
        {(d) => (
          <>
            {[
              ["Not financial advice", d.not_financial_advice],
              ["Card terms", d.verify_with_issuer],
              ["Last verified", d.last_verified_label],
              ["Our data", d.data_may_differ],
              ["No affiliation", d.no_affiliation],
            ].map(([title, body]) => (
              <Section key={title} title={title} kind="content">
                <Txt variant="subheadline">{body}</Txt>
              </Section>
            ))}
          </>
        )}
      </QueryView>
    </Screen>
  );
}

function EntryRow({ entry }: { entry: Entry }) {
  const router = useRouter();
  const card = entry.card;
  return (
    <Row
      title={
        <View style={styles.entryTitle}>
          <Txt variant="footnote" color="secondaryLabel" numeric>
            {formatDate(entry.changed_on)}
            {card ? ` · ${card.name}` : ""}
          </Txt>
          <Txt>{entry.summary}</Txt>
        </View>
      }
      subtitle={entry.details ?? undefined}
      accessory={card ? "chevron" : undefined}
      onPress={
        card
          ? () => {
              router.navigate({ pathname: "/card/[slug]", params: { slug: card.slug } });
            }
          : undefined
      }
    />
  );
}

export function ChangelogScreen() {
  const log = useInfiniteQuery({
    queryKey: ["changelog", "infinite"],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET("/api/v1/changelog", { params: { query: { limit: PAGE, offset: pageParam } } }),
      ),
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + p.entries.length, 0);
      return loaded < last.total ? loaded : undefined;
    },
  });
  const entries = log.data?.pages.flatMap((p) => p.entries) ?? [];
  const disclaimer = log.data?.pages[0]?.disclaimer;
  return (
    <>
      <Stack.Screen options={{ title: "Changelog" }} />
      {log.isPending ? (
        <Loading label="Loading the changelog" />
      ) : log.isError ? (
        <ErrorState error={log.error} onRetry={() => void log.refetch()} />
      ) : (
        <FlatList
          contentInsetAdjustmentBehavior="automatic"
          data={entries}
          keyExtractor={(e) => e.id}
          contentContainerStyle={styles.list}
          onEndReachedThreshold={0.5}
          onEndReached={() => {
            if (log.hasNextPage && !log.isFetchingNextPage) void log.fetchNextPage();
          }}
          ListHeaderComponent={
            <Txt variant="footnote" color="secondaryLabel" style={styles.header}>
              Changes to card data, newest first.
            </Txt>
          }
          ListEmptyComponent={
            <EmptyState
              icon={{ ios: "clock", android: "history" }}
              title="No changes yet"
              message="When a card's rates, fees or credits change, it's listed here."
            />
          }
          ListFooterComponent={
            <View style={styles.footer}>
              {log.hasNextPage ? (
                <Button
                  title="Load More"
                  variant="plain"
                  loading={log.isFetchingNextPage}
                  onPress={() => void log.fetchNextPage()}
                />
              ) : null}
              {disclaimer ? (
                <Txt variant="footnote" color="secondaryLabel" center>
                  {disclaimer}
                </Txt>
              ) : null}
            </View>
          }
          renderItem={({ item, index }) => (
            <GroupedCell index={index} count={entries.length}>
              <EntryRow entry={item} />
            </GroupedCell>
          )}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  list: { paddingTop: SPACE.sm, paddingBottom: SPACE.section * 2 },
  header: { paddingHorizontal: SPACE.xxl, paddingBottom: SPACE.sm },
  footer: { padding: SPACE.lg, gap: SPACE.md, alignItems: "center" },
  entryTitle: { gap: 2 },
});
