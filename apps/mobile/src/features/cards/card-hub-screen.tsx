/**
 * One card in your wallet (web: CardHub): the card art with key facts, then a segmented
 * control for Overview | Fee check | Credits | Bonus | Terms (?tab= deep links). Edit,
 * close and remove live in the toolbar's More menu as well as on the Overview.
 */
import { feeText } from "@rp/shared/card-format";
import { hubTabs, type HubTab } from "@rp/shared/card-hub";
import { formatDate } from "@rp/shared/format";
import { useQueryClient } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { CardArt } from "@/components/card-art";
import { EditCardSheet } from "@/features/cards/edit-card-sheet";
import { HubBonus } from "@/features/cards/hub-bonus";
import { HubCredits } from "@/features/cards/hub-credits";
import { HubFeeCheck } from "@/features/cards/hub-fee-check";
import { HubOverview, useRemoveCard } from "@/features/cards/hub-overview";
import { HubTerms } from "@/features/cards/hub-terms";
import {
  cardTitle,
  STATUS_LABEL,
  useIsHousehold,
  useWallet,
  type WalletCard,
} from "@/features/cards/wallet-data";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";
import { LastVerified } from "@/ui/disclaimer";
import { Screen } from "@/ui/screen";
import { Segmented } from "@/ui/segmented";
import { EmptyState, ErrorState, Loading } from "@/ui/states";
import { Txt } from "@/ui/text";
import { SPACE } from "@/ui/theme";

/** Short labels so five segments fit an iPhone's width. */
const TAB_LABEL: Record<HubTab, string> = {
  overview: "Overview",
  "fee-check": "Fee check",
  credits: "Credits",
  bonus: "Bonus",
  terms: "Terms",
};

function Hero({ item }: { item: WalletCard }) {
  const household = useIsHousehold();
  const facts = [
    item.card.issuer,
    item.card.program.name,
    `${feeText(item.card.annual_fee_cents)} a year`,
  ].join(" · ");
  const since = item.closed_on
    ? `${item.status === "closed" ? "Closed" : "Changed"} ${formatDate(item.closed_on)}`
    : `Opened ${formatDate(item.opened_on)}`;
  return (
    <View style={styles.hero}>
      <View
        style={item.status === "open" ? null : styles.past}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
      >
        <CardArt
          name={item.card.name}
          issuer={item.card.issuer}
          network={item.card.network}
          color={item.card.color}
          nickname={item.nickname}
          annualFeeCents={item.card.annual_fee_cents}
        />
      </View>
      <View style={styles.facts}>
        {item.nickname ? (
          <Txt variant="headline" accessibilityRole="header">
            {item.card.name}
          </Txt>
        ) : null}
        <Txt variant="subheadline" color="secondaryLabel">
          {facts}
        </Txt>
        <Txt variant="subheadline" color="secondaryLabel">
          {since}
          {household ? ` · Held by ${item.member.name}` : ""}
        </Txt>
        <View style={styles.badges}>
          <Badge
            label={STATUS_LABEL[item.status]}
            tone={item.status === "open" ? "success" : "neutral"}
          />
          {item.customized ? <Badge label="Your edits" /> : null}
          <LastVerified date={item.card.last_verified_on} />
        </View>
      </View>
    </View>
  );
}

function Hub({ item }: { item: WalletCard }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ tab?: string }>();
  const tabs = hubTabs(item.status);
  const tab: HubTab = tabs.find((t) => t === params.tab) ?? "overview";
  const [sheet, setSheet] = useState<"edit" | "close" | null>(null);
  const { ask } = useRemoveCard(item);
  const setTab = (next: HubTab) => {
    router.setParams({ tab: next === "overview" ? undefined : next });
  };
  return (
    <>
      <Stack.Screen options={{ title: cardTitle(item) }} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu icon="ellipsis" accessibilityLabel="More">
          <Stack.Toolbar.MenuAction
            icon="pencil"
            onPress={() => {
              setSheet("edit");
            }}
          >
            Edit details
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction
            icon="info.circle"
            onPress={() => {
              router.push(`/card/${item.card.slug}`);
            }}
          >
            Full card details
          </Stack.Toolbar.MenuAction>
          {item.status === "open" ? (
            <Stack.Toolbar.MenuAction
              icon="archivebox"
              onPress={() => {
                setSheet("close");
              }}
            >
              Close card
            </Stack.Toolbar.MenuAction>
          ) : null}
          <Stack.Toolbar.MenuAction icon="trash" destructive onPress={ask}>
            Remove card
          </Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
      <Screen disclaimer="issuer" onRefresh={() => queryClient.invalidateQueries()}>
        <Hero item={item} />
        <Segmented
          label="Card sections"
          options={tabs.map((t) => ({ value: t, label: TAB_LABEL[t] }))}
          value={tab}
          onChange={setTab}
        />
        {tab === "overview" ? (
          <HubOverview
            item={item}
            onEdit={() => {
              setSheet("edit");
            }}
            onCloseCard={() => {
              setSheet("close");
            }}
            onEditTerms={() => {
              setTab("terms");
            }}
          />
        ) : tab === "fee-check" ? (
          <HubFeeCheck id={item.id} />
        ) : tab === "credits" ? (
          <HubCredits id={item.id} />
        ) : tab === "bonus" ? (
          <HubBonus id={item.id} />
        ) : (
          <HubTerms id={item.id} />
        )}
      </Screen>
      {sheet ? (
        <EditCardSheet
          key={sheet}
          item={item}
          visible
          closing={sheet === "close"}
          onClose={() => {
            setSheet(null);
          }}
        />
      ) : null}
    </>
  );
}

export function CardHubScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const wallet = useWallet();
  if (wallet.isPending) {
    return (
      <>
        <Stack.Screen options={{ title: "Card" }} />
        <Screen>
          <Loading label="Loading your card" />
        </Screen>
      </>
    );
  }
  if (wallet.isError) {
    return (
      <>
        <Stack.Screen options={{ title: "Card" }} />
        <Screen>
          <ErrorState error={wallet.error} onRetry={() => void wallet.refetch()} />
        </Screen>
      </>
    );
  }
  const item = wallet.data.cards.find((c) => c.id === id);
  if (!item) {
    return (
      <>
        <Stack.Screen options={{ title: "Card not found" }} />
        <Screen>
          <EmptyState
            icon={{ ios: "creditcard", android: "credit_card" }}
            title="We couldn't find that card"
            message="It may have been removed, or it belongs to a different account."
            action={
              <Button
                title="Back to my cards"
                onPress={() => {
                  router.navigate("/cards");
                }}
              />
            }
          />
        </Screen>
      </>
    );
  }
  return <Hub item={item} />;
}

const styles = StyleSheet.create({
  hero: { gap: SPACE.lg },
  past: { opacity: 0.6 },
  facts: { gap: SPACE.xs, paddingHorizontal: SPACE.xs },
  badges: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: SPACE.xs,
    alignItems: "center",
    marginTop: SPACE.xs,
  },
});
