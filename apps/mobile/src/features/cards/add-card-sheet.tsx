/**
 * Add a card (web: AddCardDialog), as a form sheet: find the card in the catalog, then say
 * when you opened it. `?slug=` preselects a card ("I have this card"). No card numbers.
 */
import { unwrap, type CatalogCard, type components } from "@rp/api-client";
import { feeText } from "@rp/shared/card-format";
import { todayIso } from "@rp/shared/format";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { FlatList, StyleSheet, TextInput, View } from "react-native";

import { CardArt } from "@/components/card-art";
import { ChoiceRows, confirmDiscard, DateRow, InlineError, SwitchRow } from "@/features/cards/form";
import {
  afterAdd,
  NO_NUMBERS_HINT,
  useHouseholdMembers,
  useWallet,
} from "@/features/cards/wallet-data";
import { api } from "@/lib/api";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";
import { LastVerified } from "@/ui/disclaimer";
import { Field } from "@/ui/field";
import { haptic } from "@/ui/haptics";
import { Icon } from "@/ui/icon";
import { Row, Section } from "@/ui/list";
import { Screen } from "@/ui/screen";
import { EmptyState, ErrorState, errorMessage, Loading } from "@/ui/states";
import { Txt, TYPE } from "@/ui/text";
import { HIT, RADIUS, SPACE, useTheme } from "@/ui/theme";

/** How many catalog matches the list shows at once (as on the web). */
const MAX_MATCHES = 40;

function useCatalog() {
  return useQuery({
    queryKey: ["catalog", "cards", {}],
    queryFn: () => unwrap(api.GET("/api/v1/catalog/cards")),
  });
}

function matchCards(cards: CatalogCard[], filter: string): CatalogCard[] {
  const words = filter.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return cards.filter((c) => {
    const text = `${c.name} ${c.issuer} ${c.program.name}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

function SearchField({ value, onChange }: { value: string; onChange: (text: string) => void }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.search, { backgroundColor: colors.fill }]}>
      <Icon
        name={{ ios: "magnifyingglass", android: "search" }}
        size={16}
        color={colors.secondaryLabel}
      />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder="Card name, issuer or program"
        placeholderTextColor={colors.secondaryLabel}
        accessibilityLabel="Find your card"
        autoCorrect={false}
        autoCapitalize="none"
        clearButtonMode="while-editing"
        returnKeyType="search"
        selectionColor={colors.tint}
        maxFontSizeMultiplier={2}
        style={[TYPE.body, styles.searchInput, { color: colors.label }]}
      />
    </View>
  );
}

function CardRow({
  card,
  owned,
  onPick,
}: {
  card: CatalogCard;
  owned: boolean;
  onPick: () => void;
}) {
  return (
    <Row
      leading={
        <View style={styles.thumb}>
          <CardArt
            size="sm"
            name={card.name}
            issuer={card.issuer}
            network={card.network}
            color={card.color}
            annualFeeCents={card.annual_fee_cents}
          />
        </View>
      }
      title={card.name}
      subtitle={`${card.issuer} · ${feeText(card.annual_fee_cents)} a year`}
      accessory={owned ? <Badge label="In your cards" /> : "chevron"}
      accessibilityLabel={`${card.name}, ${card.issuer}, ${feeText(card.annual_fee_cents)} a year${owned ? ", in your cards" : ""}`}
      onPress={onPick}
    />
  );
}

function Picker({
  catalog,
  owned,
  onPick,
}: {
  catalog: CatalogCard[];
  owned: Set<string>;
  onPick: (slug: string) => void;
}) {
  const { colors } = useTheme();
  const [filter, setFilter] = useState("");
  const matches = useMemo(() => matchCards(catalog, filter), [catalog, filter]);
  const shown = matches.slice(0, MAX_MATCHES);
  const count =
    matches.length === 0
      ? "No cards match. Try the issuer's name, like Chase or Amex."
      : matches.length > MAX_MATCHES
        ? `Showing ${MAX_MATCHES} of ${matches.length}. Keep typing to narrow it down.`
        : `${matches.length} card${matches.length === 1 ? "" : "s"}.`;
  return (
    <FlatList
      data={shown}
      keyExtractor={(c) => c.slug}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      automaticallyAdjustKeyboardInsets
      contentContainerStyle={styles.list}
      ListHeaderComponent={
        <View style={styles.listHeader}>
          <Txt variant="subheadline" color="secondaryLabel">
            Pick the card from the catalog and tell us when you opened it. No card numbers.
          </Txt>
          <SearchField value={filter} onChange={setFilter} />
        </View>
      }
      renderItem={({ item, index }) => (
        <View
          style={[
            styles.item,
            { backgroundColor: colors.surface },
            index === 0 ? styles.first : null,
            index === shown.length - 1 ? styles.last : null,
          ]}
        >
          {index > 0 ? (
            <View style={[styles.separator, { backgroundColor: colors.separator }]} />
          ) : null}
          <CardRow
            card={item}
            owned={owned.has(item.slug)}
            onPick={() => {
              haptic.selection();
              onPick(item.slug);
            }}
          />
        </View>
      )}
      ListEmptyComponent={
        <EmptyState
          icon={{ ios: "magnifyingglass", android: "search" }}
          title="No cards match"
          message="Try the issuer's name, like Chase or Amex."
        />
      }
      ListFooterComponent={
        shown.length > 0 ? (
          <Txt
            variant="footnote"
            color="secondaryLabel"
            style={styles.count}
            accessibilityLiveRegion="polite"
          >
            {count}
          </Txt>
        ) : undefined
      }
    />
  );
}

type Body = components["schemas"]["WalletCardCreate"];

export function AddCardSheet() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ slug?: string }>();
  const preselect = typeof params.slug === "string" ? params.slug : "";
  const catalog = useCatalog();
  const wallet = useWallet();
  const members = useHouseholdMembers().data?.members ?? [];
  const primary = members.find((m) => m.is_primary) ?? members[0];

  const [slug, setSlug] = useState(preselect);
  const [openedOn, setOpenedOn] = useState<string>(todayIso());
  const [nickname, setNickname] = useState("");
  const [memberId, setMemberId] = useState<string | null>(null);
  const [counts524, setCounts524] = useState(true);
  const [applePay, setApplePay] = useState(true);
  const [touched, setTouched] = useState(false);

  const all = catalog.data?.cards ?? [];
  const chosen = all.find((c) => c.slug === slug);
  const owned = new Set((wallet.data?.cards ?? []).map((c) => c.card.slug));
  const applePayRates = chosen?.earn.some((e) => e.apple_pay_only) ?? false;
  const dirty = touched || (slug !== "" && slug !== preselect);

  const add = useMutation({
    mutationFn: (body: Body) => unwrap(api.POST("/api/v1/wallet/cards", { body })),
    onSuccess: async (card) => {
      haptic.success();
      await afterAdd(queryClient);
      router.dismiss();
      router.push(`/wallet/${card.id}`);
    },
    onError: () => {
      haptic.error();
    },
  });

  const save = () => {
    if (!chosen || add.isPending) return;
    add.mutate({
      card_slug: chosen.slug,
      opened_on: openedOn,
      status: "open",
      counts_toward_524: counts524,
      pays_with_apple_pay: applePayRates ? applePay : true,
      member_id: memberId,
      nickname: nickname.trim() === "" ? null : nickname.trim(),
      notes: null,
    });
  };
  const cancel = () => {
    if (dirty) {
      confirmDiscard(() => {
        router.back();
      }, "this card");
    } else {
      router.back();
    }
  };
  const edit = <T,>(set: (v: T) => void) => {
    return (v: T) => {
      setTouched(true);
      set(v);
    };
  };

  const header = (
    <>
      <Stack.Screen options={{ gestureEnabled: !dirty }} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button icon="xmark" accessibilityLabel="Cancel" onPress={cancel} />
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon="checkmark"
          variant="prominent"
          accessibilityLabel={chosen ? `Add ${chosen.name}` : "Add card"}
          disabled={!chosen || add.isPending}
          onPress={save}
        />
      </Stack.Toolbar>
    </>
  );

  if (catalog.isPending) {
    return (
      <>
        {header}
        <Screen>
          <Loading label="Loading the card catalog" />
        </Screen>
      </>
    );
  }
  if (catalog.isError) {
    return (
      <>
        {header}
        <Screen>
          <ErrorState error={catalog.error} onRetry={() => void catalog.refetch()} />
        </Screen>
      </>
    );
  }
  if (!chosen) {
    return (
      <>
        {header}
        <Picker
          catalog={all}
          owned={owned}
          onPick={(next) => {
            setSlug(next);
          }}
        />
      </>
    );
  }

  return (
    <>
      {header}
      <Screen disclaimer="issuer">
        <Section>
          <Row
            leading={
              <View style={styles.thumbLarge}>
                <CardArt
                  size="sm"
                  name={chosen.name}
                  issuer={chosen.issuer}
                  network={chosen.network}
                  color={chosen.color}
                  annualFeeCents={chosen.annual_fee_cents}
                />
              </View>
            }
            title={<Txt variant="headline">{chosen.name}</Txt>}
            subtitle={
              <View style={styles.chosenSub}>
                <Txt variant="subheadline" color="secondaryLabel">
                  {chosen.issuer} · {feeText(chosen.annual_fee_cents)} a year
                </Txt>
                <LastVerified date={chosen.last_verified_on} />
                {owned.has(chosen.slug) ? <Badge label="Already in your cards" /> : null}
              </View>
            }
          />
          <Row
            title="Choose a different card"
            onPress={() => {
              haptic.selection();
              setSlug("");
            }}
          />
        </Section>
        <Section title="Details" footer={NO_NUMBERS_HINT}>
          <DateRow
            label="Opened on"
            value={openedOn}
            maximumDate={todayIso()}
            onChange={(iso) => {
              if (iso) edit(setOpenedOn)(iso);
            }}
          />
          <Field
            label="Nickname"
            placeholder="Optional"
            value={nickname}
            onChangeText={edit(setNickname)}
            maxLength={100}
            returnKeyType="done"
          />
        </Section>
        {members.length > 1 ? (
          <Section title="Held by" footer="Whose card it is: their spending and 5/24 count.">
            <ChoiceRows
              label="Household member"
              options={members.map((m) => ({
                value: m.id,
                label: m.is_primary ? `${m.name} (you)` : m.name,
              }))}
              value={memberId ?? primary?.id ?? null}
              onChange={edit(setMemberId)}
            />
          </Section>
        ) : null}
        <Section
          footer={
            applePayRates
              ? "Some of this card's rates only apply with Apple Pay. Turn it off if you mostly use the physical card or the card number."
              : "Turn off for business cards that don't appear on your personal credit report."
          }
        >
          <SwitchRow
            title="Counts toward 5/24"
            value={counts524}
            onValueChange={edit(setCounts524)}
          />
          {applePayRates ? (
            <SwitchRow
              title="I pay with Apple Pay"
              value={applePay}
              onValueChange={edit(setApplePay)}
            />
          ) : null}
        </Section>
        {add.isError ? <InlineError message={errorMessage(add.error)} /> : null}
        <Button
          title={add.isPending ? "Adding…" : `Add ${chosen.name}`}
          size="large"
          block
          loading={add.isPending}
          onPress={save}
        />
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: SPACE.lg, paddingTop: SPACE.sm, paddingBottom: SPACE.section * 2 },
  listHeader: { gap: SPACE.md, paddingBottom: SPACE.lg },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    minHeight: HIT,
    paddingHorizontal: SPACE.md,
    borderRadius: RADIUS.capsule,
  },
  searchInput: { flex: 1, paddingVertical: SPACE.sm },
  item: { overflow: "hidden" },
  first: { borderTopLeftRadius: RADIUS.section, borderTopRightRadius: RADIUS.section },
  last: { borderBottomLeftRadius: RADIUS.section, borderBottomRightRadius: RADIUS.section },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: SPACE.lg },
  thumb: { width: 48 },
  thumbLarge: { width: 72 },
  chosenSub: { gap: SPACE.xs, marginTop: 2 },
  count: { paddingHorizontal: SPACE.lg, paddingTop: SPACE.sm },
});
