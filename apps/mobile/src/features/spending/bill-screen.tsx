/**
 * Add or edit a recurring bill, as a form sheet (web: recurring-panel.tsx's AddBill and
 * BillItem edit). Same fields and checks as the web: adding takes the merchant, amount,
 * frequency, first charge date, category and card; editing changes the amount and card
 * (and pauses or resumes it). `?id=` edits.
 */
import { unwrap, type components } from "@rp/api-client";
import { centsToInput, formatDate, parseDollarsToCents, todayIso } from "@rp/shared/format";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";

import { DateRow, OptionRow, SwitchRow } from "@/features/plan/controls";
import { CardChooser, SheetToolbar, useSheetGuard } from "@/features/spending/form";
import { FREQUENCIES, FREQUENCY_LABEL, type Bill, type Frequency } from "@/features/spending/lib";
import { MerchantSuggestions } from "@/features/spending/merchant-suggestions";
import { useCategories, useWallet } from "@/features/spending/queries";
import { api } from "@/lib/api";
import { RECURRING_KEY, TX_KEY } from "@/lib/keys";
import { Field } from "@/ui/field";
import { haptic } from "@/ui/haptics";
import { Row, Section } from "@/ui/list";
import { Screen } from "@/ui/screen";
import { EmptyState, errorMessage, Loading } from "@/ui/states";
import { Txt } from "@/ui/text";

const FREQUENCY_OPTIONS = FREQUENCIES.map((f) => ({ value: f, label: FREQUENCY_LABEL[f] }));

export function BillScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const bills = useQuery({
    queryKey: RECURRING_KEY,
    queryFn: () => unwrap(api.GET("/api/v1/recurring")),
    enabled: Boolean(id),
  });
  if (!id) return <BillForm bill={null} />;
  if (bills.isPending) {
    return (
      <Screen>
        <Loading label="Loading the bill" />
      </Screen>
    );
  }
  const bill = bills.data?.bills.find((b) => b.id === id);
  if (!bill) {
    return (
      <Screen>
        <EmptyState
          icon={{ ios: "questionmark.circle", android: "help" }}
          title="Couldn't find this bill"
          message={bills.error ? errorMessage(bills.error) : "It may have been removed."}
        />
      </Screen>
    );
  }
  return <BillForm bill={bill} />;
}

function BillForm({ bill }: { bill: Bill | null }) {
  const client = useQueryClient();
  const wallet = useWallet();
  const categories = useCategories();
  const [merchantText, setMerchantText] = useState(bill?.merchant_text ?? "");
  const [merchantSlug, setMerchantSlug] = useState<string | null>(bill?.merchant?.slug ?? null);
  const [merchantFocused, setMerchantFocused] = useState(false);
  const [categorySlug, setCategorySlug] = useState("");
  const [amount, setAmount] = useState(bill ? centsToInput(bill.amount_cents) : "");
  const [frequency, setFrequency] = useState<Frequency>(bill?.frequency ?? "monthly");
  const [firstChargeOn, setFirstChargeOn] = useState(todayIso());
  const [cardId, setCardId] = useState(bill?.card?.id ?? "");
  const [active, setActive] = useState(bill?.active ?? true);
  const cards = (wallet.data?.cards ?? []).filter((c) => c.status === "open" || c.id === cardId);
  const cents = parseDollarsToCents(amount);
  const amountOk = cents != null && cents > 0;
  const valid = amountOk && (bill !== null || merchantText.trim() !== "");
  const dirty = bill
    ? amount !== centsToInput(bill.amount_cents) ||
      cardId !== (bill.card?.id ?? "") ||
      active !== bill.active
    : merchantText !== "" || amount !== "";
  const guard = useSheetGuard(dirty);

  const after = {
    onSuccess: async () => {
      haptic.success();
      await client.invalidateQueries({ queryKey: RECURRING_KEY });
      await client.invalidateQueries({ queryKey: TX_KEY });
      guard.finish();
    },
    onError: () => {
      haptic.error();
    },
  };
  const add = useMutation({
    mutationFn: (body: components["schemas"]["RecurringIn"]) =>
      unwrap(api.POST("/api/v1/recurring", { body })),
    ...after,
  });
  const update = useMutation({
    mutationFn: (body: components["schemas"]["RecurringUpdate"]) =>
      unwrap(
        api.PATCH("/api/v1/recurring/{bill_id}", {
          params: { path: { bill_id: bill?.id ?? "" } },
          body,
        }),
      ),
    ...after,
  });
  const failed = add.error ?? update.error;
  const saving = add.isPending || update.isPending;
  const save = () => {
    if (!valid) return;
    if (bill) {
      update.mutate({
        amount_cents: cents,
        user_card_id: cardId || null,
        ...(active !== bill.active ? { active } : {}),
      });
    } else {
      add.mutate({
        merchant_slug: merchantSlug,
        merchant_text: merchantText,
        category_slug: categorySlug || null,
        amount_cents: cents,
        frequency,
        first_charge_on: firstChargeOn || todayIso(),
        user_card_id: cardId || null,
      });
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: bill ? bill.merchant_text : "Add a bill" }} />
      <SheetToolbar
        onCancel={guard.cancel}
        onSave={save}
        saveLabel={bill ? "Save" : "Add"}
        canSave={valid && !saving}
      />
      <Screen>
        {bill ? null : (
          <Section
            title="Bill"
            footer="Subscriptions and bills log themselves on each charge date. A first charge date in the past adds the charges since then (up to 2 years)."
          >
            <Field
              label="Merchant"
              placeholder="e.g. Netflix"
              value={merchantText}
              maxLength={200}
              autoCorrect={false}
              onFocus={() => {
                setMerchantFocused(true);
              }}
              onBlur={() => {
                setMerchantFocused(false);
              }}
              onChangeText={(t) => {
                setMerchantText(t);
                setMerchantSlug(null);
              }}
            />
            {merchantFocused && !merchantSlug ? (
              <MerchantSuggestions
                text={merchantText}
                onPick={(m) => {
                  setMerchantText(m.name);
                  setMerchantSlug(m.slug);
                  setCategorySlug(m.default_category.slug);
                }}
              />
            ) : null}
            <OptionRow
              label="Category"
              value={categorySlug}
              options={[
                { value: "", label: "From the merchant" },
                ...(categories.data ?? []).map((c) => ({ value: c.slug, label: c.name })),
              ]}
              onChange={setCategorySlug}
            />
          </Section>
        )}
        <Section
          title="Charge"
          footer={
            bill
              ? active
                ? `Next charge ${formatDate(bill.next_charge_on)}.`
                : "Paused: no new charges are logged."
              : undefined
          }
        >
          <Field
            label="Amount ($)"
            placeholder="0.00"
            keyboardType="decimal-pad"
            value={amount}
            error={amount !== "" && !amountOk ? "Enter an amount like 15.99." : null}
            onChangeText={setAmount}
          />
          {bill ? (
            <Row title="How often" detail={FREQUENCY_LABEL[bill.frequency]} />
          ) : (
            <OptionRow
              label="How often"
              value={frequency}
              options={FREQUENCY_OPTIONS}
              onChange={setFrequency}
            />
          )}
          {bill ? (
            <SwitchRow label="Active" value={active} onChange={setActive} />
          ) : (
            <DateRow label="First charge" value={firstChargeOn} onChange={setFirstChargeOn} />
          )}
        </Section>
        <Section title="Charged to">
          <CardChooser cards={cards} value={cardId} onChange={setCardId} />
        </Section>
        {failed ? (
          <Txt variant="footnote" color="destructive" accessibilityLiveRegion="polite">
            {errorMessage(failed)}
          </Txt>
        ) : null}
      </Screen>
    </>
  );
}
