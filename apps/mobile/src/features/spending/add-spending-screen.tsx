/**
 * Log or edit a purchase, in a sheet (web: spending-form.tsx). A large amount first, the
 * merchant with live catalog suggestions (picking one sets the category), the card you
 * used with the engine's best card for this purchase, then the date and details.
 *
 * Params: `?id=` edits a transaction from the Spending list; `?card=`, `?merchant=` and
 * `?category=` prefill a new one (Best card's "Log a purchase").
 */
import { applePayOption, applePayValue, billNote, paidWithApplePay } from "@rp/shared/apple-pay";
import { unwrap } from "@rp/api-client";
import { centsToInput, formatUsd, parseDollarsToCents, todayIso } from "@rp/shared/format";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useRef, useState } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type TextInputInstance,
} from "react-native";

import { DateRow, OptionRow, SwitchRow } from "@/features/plan/controls";
import { useDebouncedValue } from "@/features/plan/use-debounced-value";
import { ActionChip, CardChooser, SheetToolbar, useSheetGuard } from "@/features/spending/form";
import { MerchantSuggestions } from "@/features/spending/merchant-suggestions";
import {
  draftFromQuickAdd,
  draftFromTx,
  emptyDraft,
  findCachedTx,
  sameDraft,
  txFields,
  validateDraft,
  type Draft,
  type Tx,
} from "@/features/spending/lib";
import {
  useBestCard,
  useCategories,
  useHouseholdMembers,
  useWallet,
} from "@/features/spending/queries";
import { api } from "@/lib/api";
import { QUICK_ADD_KEY, TX_KEY } from "@/lib/keys";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { haptic } from "@/ui/haptics";
import { Icon } from "@/ui/icon";
import { Row, Section } from "@/ui/list";
import { Screen } from "@/ui/screen";
import { Segmented } from "@/ui/segmented";
import { EmptyState, errorMessage } from "@/ui/states";
import { Txt } from "@/ui/text";
import { SPACE, useTheme } from "@/ui/theme";

const KINDS = [
  { value: "purchase", label: "Purchase" },
  { value: "refund", label: "Refund" },
] as const;

type Params = Partial<Record<"id" | "card" | "merchant" | "category", string>>;

export function AddSpendingScreen() {
  const params = useLocalSearchParams<Params>();
  const client = useQueryClient();
  const router = useRouter();
  const [editing] = useState<Tx | undefined>(() =>
    params.id ? findCachedTx(client, params.id) : undefined,
  );
  if (params.id && !editing) {
    return (
      <>
        <Stack.Screen options={{ title: "Edit purchase" }} />
        <Screen>
          <EmptyState
            icon={{ ios: "doc.questionmark", android: "help" }}
            title="Couldn't open this purchase"
            message="Open it again from your Spending list."
            action={
              <Button
                title="Close"
                variant="tinted"
                onPress={() => {
                  router.back();
                }}
              />
            }
          />
        </Screen>
      </>
    );
  }
  const initial: Draft = editing
    ? draftFromTx(editing)
    : {
        ...emptyDraft(),
        cardId: params.card ?? "",
        merchantText: params.merchant ?? "",
        categorySlug: params.category ?? "",
      };
  return <SpendingForm editing={editing} initial={initial} />;
}

function QuickAddChips({ onPick }: { onPick: (draft: (base: Draft) => Draft) => void }) {
  const presets = useQuery({
    queryKey: QUICK_ADD_KEY,
    queryFn: () => unwrap(api.GET("/api/v1/quick-add")),
  });
  const list = presets.data?.presets ?? [];
  if (presets.isPending) return null;
  if (list.length === 0) {
    return (
      <Txt variant="footnote" color="secondaryLabel" style={styles.inset}>
        Tip: turn on &quot;Save as quick-add&quot; below for one-tap logging next time.
      </Txt>
    );
  }
  return (
    <View style={styles.chipsBlock}>
      <Txt variant="footnote" color="secondaryLabel" style={styles.inset}>
        QUICK ADD
      </Txt>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chips}
        accessibilityLabel="Quick add"
      >
        {list.map((q) => (
          <ActionChip
            key={q.id ?? `s-${q.merchant_text}`}
            label={`${q.merchant_text}${q.default_amount_cents ? ` · ${formatUsd(q.default_amount_cents)}` : ""}`}
            accessibilityHint={`Fills in ${q.category.name}${q.card ? ` on ${q.card.nickname ?? q.card.name}` : ""}${q.suggested ? ". Suggested from your spending" : ""}`}
            onPress={() => {
              onPick((base) => draftFromQuickAdd(q, base));
            }}
          />
        ))}
      </ScrollView>
    </View>
  );
}

function AmountInput({
  value,
  onChange,
  refund,
  autoFocus,
  invalid,
}: {
  value: string;
  onChange: (text: string) => void;
  refund: boolean;
  autoFocus: boolean;
  invalid: boolean;
}) {
  const { colors } = useTheme();
  const input = useRef<TextInputInstance>(null);
  return (
    <Pressable accessible={false} onPress={() => input.current?.focus()} style={styles.amount}>
      <Txt variant="largeTitle" color={value ? "label" : "tertiaryLabel"} style={styles.dollar}>
        {refund ? "−$" : "$"}
      </Txt>
      <TextInput
        ref={input}
        value={value}
        onChangeText={(t) => {
          // Digits and one decimal point, at most two decimals.
          const cleaned = t.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1");
          const [whole = "", dec] = cleaned.split(".");
          onChange(dec === undefined ? whole : `${whole}.${dec.slice(0, 2)}`);
        }}
        onBlur={() => {
          const cents = parseDollarsToCents(value);
          if (cents != null && value !== "") onChange(centsToInput(cents));
        }}
        placeholder="0.00"
        placeholderTextColor={colors.tertiaryLabel}
        keyboardType="decimal-pad"
        autoFocus={autoFocus}
        accessibilityLabel="Amount in dollars"
        accessibilityHint={invalid ? "Enter an amount like 42.50." : undefined}
        selectionColor={colors.tint}
        maxFontSizeMultiplier={1.4}
        style={[styles.amountInput, { color: colors.label }]}
      />
    </Pressable>
  );
}

function SpendingForm({ editing, initial }: { editing?: Tx; initial: Draft }) {
  const router = useRouter();
  const client = useQueryClient();
  const { colors } = useTheme();
  const wallet = useWallet();
  const categories = useCategories();
  const members = useHouseholdMembers().data?.members ?? [];
  const [draft, setDraft] = useState<Draft>(initial);
  const [fromQuickAdd, setFromQuickAdd] = useState(false);
  const [saveAsQuickAdd, setSaveAsQuickAdd] = useState(false);
  const [merchantFocused, setMerchantFocused] = useState(false);
  const set = (patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...patch }));
  };

  const cards = wallet.data?.cards ?? [];
  const selectedCard = cards.find((c) => c.id === draft.cardId);
  const applePay = applePayOption(selectedCard, draft.categorySlug, categories.data ?? []);
  const primary = members.find((m) => m.is_primary);
  const [memberId, setMemberId] = useState<string>("");
  const member = memberId !== "" ? memberId : (selectedCard?.member.id ?? primary?.id ?? "");
  const household = members.length > 1;
  const choices = cards.filter(
    (c) => (c.status === "open" || c.id === draft.cardId) && (!household || c.member.id === member),
  );

  const { cents, errors } = validateDraft(draft);
  const valid = Object.keys(errors).length === 0;
  const dirty = !sameDraft(draft, initial) || saveAsQuickAdd;
  const guard = useSheetGuard(dirty);

  const lookupInput = useMemo(
    () =>
      draft.merchantSlug || draft.categorySlug
        ? {
            ...(draft.merchantSlug ? { merchant: draft.merchantSlug } : {}),
            ...(draft.categorySlug && !draft.merchantSlug ? { category: draft.categorySlug } : {}),
            amount_cents: cents ?? 10000,
            portal: draft.viaPortal,
          }
        : null,
    [draft.merchantSlug, draft.categorySlug, cents, draft.viaPortal],
  );
  const lookup = useBestCard(useDebouncedValue(lookupInput, 300));
  const top = lookup.data?.rankings[0];
  const best = top && top.value_cents > 0 ? top : null;

  const save = useMutation({
    mutationFn: async (amountCents: number) => {
      const fields = txFields(draft, amountCents, paidWithApplePay(applePay, draft.applePay));
      const tx = editing
        ? await unwrap(
            api.PATCH("/api/v1/transactions/{transaction_id}", {
              params: { path: { transaction_id: editing.id } },
              body: fields,
            }),
          )
        : await unwrap(
            api.POST("/api/v1/transactions", {
              body: { ...fields, source: fromQuickAdd ? "quick_add" : "manual" },
            }),
          );
      if (saveAsQuickAdd && !editing) {
        await unwrap(
          api.POST("/api/v1/quick-add", {
            body: {
              merchant_slug: tx.merchant?.slug ?? null,
              merchant_text: tx.merchant_text,
              category_slug: tx.category.slug,
              user_card_id: tx.card?.id ?? null,
              default_amount_cents: null,
            },
          }),
        );
      }
      return tx;
    },
    onSuccess: async () => {
      haptic.success();
      await client.invalidateQueries({ queryKey: TX_KEY });
      await client.invalidateQueries({ queryKey: QUICK_ADD_KEY });
      guard.finish();
    },
    onError: () => {
      haptic.error();
    },
  });

  const remove = useMutation({
    mutationFn: (id: string) =>
      unwrap(
        api.DELETE("/api/v1/transactions/{transaction_id}", {
          params: { path: { transaction_id: id } },
        }),
      ),
    onSuccess: async () => {
      haptic.success();
      await client.invalidateQueries({ queryKey: TX_KEY });
      guard.finish();
    },
    onError: () => {
      haptic.error();
    },
  });

  const submit = () => {
    if (cents == null || !valid) return;
    save.mutate(cents);
  };

  const categoryOptions = [
    { value: "", label: "From the merchant" },
    ...(categories.data ?? []).map((c) => ({ value: c.slug, label: c.name })),
  ];
  if (draft.categorySlug && !categoryOptions.some((o) => o.value === draft.categorySlug)) {
    categoryOptions.push({
      value: draft.categorySlug,
      label:
        editing?.category.slug === draft.categorySlug ? editing.category.name : draft.categorySlug,
    });
  }
  const showSuggestions =
    merchantFocused && !draft.merchantSlug && draft.merchantText.trim().length >= 2;
  const bestName = best ? (best.card.nickname ?? best.card.name) : "";

  return (
    <>
      <Stack.Screen options={{ title: editing ? "Edit purchase" : "Log spending" }} />
      <SheetToolbar
        onCancel={guard.cancel}
        onSave={submit}
        saveLabel={editing ? "Save" : "Add"}
        canSave={valid && !save.isPending}
      />
      <Screen disclaimer>
        {!editing ? (
          <QuickAddChips
            onPick={(make) => {
              setDraft(make);
              setFromQuickAdd(true);
            }}
          />
        ) : null}

        <View style={styles.hero}>
          <AmountInput
            value={draft.amount}
            onChange={(amount) => {
              set({ amount });
            }}
            refund={draft.kind === "refund"}
            autoFocus={!editing && initial.amount === "" && initial.merchantText === ""}
            invalid={draft.amount !== "" && errors.amount !== undefined}
          />
          {draft.amount !== "" && errors.amount ? (
            <Txt variant="footnote" color="destructive" center>
              {errors.amount}
            </Txt>
          ) : null}
          <Segmented
            label="Purchase or refund"
            options={KINDS}
            value={draft.kind}
            onChange={(kind) => {
              set({ kind });
            }}
          />
        </View>

        {cards.length === 0 && wallet.isSuccess ? (
          <Section kind="content">
            <Txt variant="headline">Add your cards first</Txt>
            <Txt variant="subheadline" color="secondaryLabel">
              Then pick the card you used for each purchase, so we can tell what it earned and what
              another card would have.
            </Txt>
            <Button
              title="Add a card"
              variant="tinted"
              icon={{ ios: "plus", android: "add" }}
              onPress={() => {
                router.push("/add-card");
              }}
            />
          </Section>
        ) : null}

        <Section
          title="Merchant"
          footer="The category fills in from the merchant. Change it if your card coded it differently."
        >
          <Field
            label="Merchant"
            placeholder="e.g. Costco"
            value={draft.merchantText}
            maxLength={200}
            autoCorrect={false}
            returnKeyType="done"
            onFocus={() => {
              setMerchantFocused(true);
            }}
            onBlur={() => {
              setMerchantFocused(false);
            }}
            onChangeText={(merchantText) => {
              // Typing again unlinks the catalog merchant (the API re-links exact names).
              set({ merchantText, merchantSlug: null });
            }}
          />
          {showSuggestions ? (
            <MerchantSuggestions
              text={draft.merchantText}
              onPick={(m) => {
                set({
                  merchantText: m.name,
                  merchantSlug: m.slug,
                  categorySlug: m.default_category.slug,
                });
              }}
            />
          ) : null}
          <OptionRow
            label="Category"
            value={draft.categorySlug}
            options={categoryOptions}
            onChange={(categorySlug) => {
              set({ categorySlug });
            }}
          />
        </Section>

        {cards.length > 0 ? (
          <Section
            title="Card used"
            footer={
              [
                best?.card.id === draft.cardId
                  ? `That's your best card here: ${best.cents_per_dollar}¢ per $1.`
                  : null,
                applePay.kind === "bill" ? billNote(applePay) : null,
              ]
                .filter(Boolean)
                .join(" ") || undefined
            }
          >
            {best && best.card.id !== draft.cardId ? (
              <Row
                icon={{ ios: "sparkles", android: "auto_awesome" }}
                iconColor={colors.success}
                title={`Best: ${bestName}`}
                subtitle={`${best.cents_per_dollar}¢ per $1${best.reasons[0] ? ` · ${best.reasons[0]}` : ""}`}
                accessory={
                  <Button
                    title="Use"
                    size="small"
                    variant="tinted"
                    accessibilityHint={`Sets the card used to ${bestName}`}
                    onPress={() => {
                      haptic.selection();
                      set({ cardId: best.card.id });
                      if (household) setMemberId("");
                    }}
                  />
                }
              />
            ) : null}
            {household ? (
              <OptionRow
                label="Member"
                value={member}
                options={members.map((m) => ({
                  value: m.id,
                  label: `${m.name}${m.is_primary ? " (you)" : ""}`,
                }))}
                onChange={setMemberId}
              />
            ) : null}
            <CardChooser
              cards={choices}
              value={draft.cardId}
              best={best?.card.id ?? null}
              onChange={(cardId) => {
                // A new card starts from its own Apple Pay setting.
                set({ cardId, applePay: null });
              }}
            />
            {applePay.kind === "choose" ? (
              <SwitchRow
                label="Paid with Apple Pay"
                value={applePayValue(applePay, draft.applePay)}
                onChange={(on) => {
                  set({ applePay: on });
                }}
              />
            ) : null}
          </Section>
        ) : null}

        <Section
          title="Details"
          footer={
            editing
              ? "Travel portal: booked through the card's own portal, e.g. Chase Travel."
              : "Travel portal: booked through the card's own portal, e.g. Chase Travel. Quick-add saves a one-tap button for next time."
          }
        >
          <DateRow
            label="Date"
            value={draft.occurredOn}
            max={todayIso()}
            onChange={(occurredOn) => {
              set({ occurredOn });
            }}
          />
          <Field
            label="Note"
            placeholder="Optional"
            value={draft.note}
            maxLength={1000}
            onChangeText={(note) => {
              set({ note });
            }}
          />
          <SwitchRow
            label="Booked through a travel portal"
            value={draft.viaPortal}
            onChange={(viaPortal) => {
              set({ viaPortal });
            }}
          />
          {!editing ? (
            <SwitchRow
              label="Save as quick-add"
              value={saveAsQuickAdd}
              onChange={setSaveAsQuickAdd}
            />
          ) : null}
        </Section>

        {save.isError ? (
          <View style={styles.errorRow} accessibilityLiveRegion="polite">
            <Icon
              name={{ ios: "exclamationmark.circle", android: "error" }}
              size={16}
              color={colors.destructive}
            />
            <Txt variant="footnote" color="destructive" style={styles.flex}>
              {errorMessage(save.error)}
            </Txt>
          </View>
        ) : null}

        {editing ? (
          <Section>
            <Row
              title="Delete purchase"
              destructive
              onPress={() => {
                Alert.alert(
                  `Delete ${editing.merchant_text}?`,
                  "This removes the purchase and what it earned.",
                  [
                    { text: "Cancel", style: "cancel" },
                    {
                      text: "Delete",
                      style: "destructive",
                      onPress: () => {
                        remove.mutate(editing.id);
                      },
                    },
                  ],
                );
              }}
            />
          </Section>
        ) : null}
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  inset: { paddingHorizontal: SPACE.lg },
  chipsBlock: { gap: SPACE.sm, marginHorizontal: -SPACE.lg },
  chips: { paddingHorizontal: SPACE.lg, gap: SPACE.sm },
  hero: { gap: SPACE.md, alignItems: "stretch" },
  amount: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    minHeight: 72,
  },
  dollar: { fontSize: 44, lineHeight: 54 },
  amountInput: {
    fontSize: 52,
    lineHeight: 60,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
    minWidth: 120,
    paddingVertical: 0,
  },
  errorRow: {
    flexDirection: "row",
    gap: SPACE.sm,
    alignItems: "flex-start",
    paddingHorizontal: SPACE.lg,
  },
  flex: { flex: 1 },
});
