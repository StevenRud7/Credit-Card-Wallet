/**
 * Cards (web: My cards). Open cards as full-width card art, Apple Wallet style; past cards
 * as rows below; a segmented switch to the statement-credits overview (?tab=credits).
 */
import { activationNeeded, splitByStatus } from "@rp/shared/card-hub";
import { formatDate } from "@rp/shared/format";
import { useQueryClient } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";

import { CardArt } from "@/components/card-art";
import { CreditsOverview } from "@/features/cards/credits-overview";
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
import { Row, Section } from "@/ui/list";
import { Screen } from "@/ui/screen";
import { Segmented } from "@/ui/segmented";
import { EmptyState, ErrorState, Loading } from "@/ui/states";
import { Txt } from "@/ui/text";
import { SPACE } from "@/ui/theme";

type View_ = "cards" | "credits";
const VIEWS: { value: View_; label: string }[] = [
  { value: "cards", label: "Cards" },
  { value: "credits", label: "Credits" },
];

function WalletCardTile({ item, household }: { item: WalletCard; household: boolean }) {
  const router = useRouter();
  const activate = activationNeeded(item);
  const title = cardTitle(item);
  const held = household ? `Held by ${item.member.name}` : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        title,
        item.nickname ? item.card.name : null,
        held,
        activate ? `Activate Q${String(activate.quarter)} now` : null,
      ]
        .filter(Boolean)
        .join(", ")}
      accessibilityHint="Opens what it earns, its fee check, credits and bonus"
      onPress={() => {
        router.push(`/wallet/${item.id}`);
      }}
      style={({ pressed }) => [styles.tile, pressed ? styles.pressed : null]}
    >
      <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <CardArt
          name={item.card.name}
          issuer={item.card.issuer}
          network={item.card.network}
          color={item.card.color}
          nickname={item.nickname}
          annualFeeCents={item.card.annual_fee_cents}
        />
      </View>
      <View style={styles.caption}>
        <View style={styles.captionText}>
          <Txt variant="headline" numberOfLines={1}>
            {title}
          </Txt>
          <Txt variant="subheadline" color="secondaryLabel" numberOfLines={1}>
            {[item.nickname ? item.card.name : item.card.program.name, held]
              .filter(Boolean)
              .join(" · ")}
          </Txt>
        </View>
        {activate ? <Badge label="Activate now" tone="warning" /> : null}
      </View>
      <View style={styles.meta}>
        <LastVerified date={item.card.last_verified_on} />
        {item.customized ? <Badge label="Your edits" /> : null}
      </View>
    </Pressable>
  );
}

function PastCards({ cards, household }: { cards: WalletCard[]; household: boolean }) {
  const router = useRouter();
  if (cards.length === 0) return null;
  return (
    <Section
      title="Past cards"
      footer="Kept for history: past spending is scored with the cards you had then."
    >
      {cards.map((c) => {
        const when = c.closed_on
          ? `${c.status === "closed" ? "Closed" : "Changed"} ${formatDate(c.closed_on)}`
          : STATUS_LABEL[c.status];
        return (
          <Row
            key={c.id}
            leading={
              <View style={styles.thumb}>
                <CardArt
                  size="sm"
                  name={c.card.name}
                  issuer={c.card.issuer}
                  network={c.card.network}
                  color={c.card.color}
                />
              </View>
            }
            title={cardTitle(c)}
            subtitle={
              <View style={styles.pastSub}>
                <Txt variant="subheadline" color="secondaryLabel">
                  {[when, household ? c.member.name : null].filter(Boolean).join(" · ")}
                </Txt>
                <LastVerified date={c.card.last_verified_on} />
              </View>
            }
            accessory="chevron"
            onPress={() => {
              router.push(`/wallet/${c.id}`);
            }}
          />
        );
      })}
    </Section>
  );
}

function CardList({ cards }: { cards: WalletCard[] }) {
  const router = useRouter();
  const household = useIsHousehold();
  const { open, past } = splitByStatus(cards);
  return (
    <>
      {open.length > 0 ? (
        <View style={styles.wallet}>
          {open.map((c) => (
            <WalletCardTile key={c.id} item={c} household={household} />
          ))}
        </View>
      ) : (
        <Section kind="content">
          <Txt variant="subheadline" color="secondaryLabel">
            No open cards. Add the cards you carry now to see which one to use.
          </Txt>
        </Section>
      )}
      <PastCards cards={past} household={household} />
      <Section footer="Every verified card, with what it earns, its fees and welcome offer.">
        <Row
          icon={{ ios: "square.grid.2x2", android: "grid_view" }}
          title="Browse all cards"
          accessory="chevron"
          onPress={() => {
            router.push("/explore");
          }}
        />
      </Section>
    </>
  );
}

export function CardsScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ tab?: string }>();
  const view: View_ = params.tab === "credits" ? "credits" : "cards";
  const wallet = useWallet();

  const toolbar = (
    <Stack.Toolbar placement="right">
      <Stack.Toolbar.Button
        icon="plus"
        accessibilityLabel="Add a card"
        onPress={() => {
          router.push("/add-card");
        }}
      />
    </Stack.Toolbar>
  );

  let body;
  if (wallet.isPending) {
    body = <Loading label="Loading your cards" />;
  } else if (wallet.isError) {
    body = <ErrorState error={wallet.error} onRetry={() => void wallet.refetch()} />;
  } else if (wallet.data.cards.length === 0) {
    body = (
      <>
        <EmptyState
          icon={{ ios: "creditcard", android: "credit_card" }}
          title="Add your first card"
          message="Pick the cards you carry from the catalog. We'll show what each one earns, where they overlap, and which one to use for what. No bank logins and no card numbers."
          action={
            <Button
              title="Add a card"
              icon={{ ios: "plus", android: "add" }}
              size="large"
              onPress={() => {
                router.push("/add-card");
              }}
            />
          }
        />
        <Section>
          <Row
            icon={{ ios: "square.grid.2x2", android: "grid_view" }}
            title="Browse all cards"
            accessory="chevron"
            onPress={() => {
              router.push("/explore");
            }}
          />
        </Section>
      </>
    );
  } else {
    body = (
      <>
        <Segmented
          label="Show"
          options={VIEWS}
          value={view}
          onChange={(next) => {
            router.setParams({ tab: next === "credits" ? "credits" : undefined });
          }}
        />
        {view === "credits" ? <CreditsOverview /> : <CardList cards={wallet.data.cards} />}
      </>
    );
  }

  return (
    <>
      {toolbar}
      <Screen disclaimer="issuer" onRefresh={() => queryClient.invalidateQueries()}>
        {body}
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  wallet: { gap: SPACE.xxl },
  tile: { gap: SPACE.md },
  pressed: { opacity: 0.85, transform: [{ scale: 0.985 }] },
  caption: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.md,
    paddingHorizontal: SPACE.xs,
  },
  captionText: { flex: 1, minWidth: 0, gap: 2 },
  thumb: { width: 48 },
  pastSub: { gap: SPACE.xs },
  meta: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm, paddingHorizontal: SPACE.xs },
});
