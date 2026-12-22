/**
 * Log an application, in a sheet (the web's add-application form): the card (catalog
 * search, or a name typed in), the date applied, the result, who applied and when the
 * bonus paid. No card numbers, ever.
 */
import { unwrap, type CatalogCard, type components } from "@rp/api-client";
import { feeText } from "@rp/shared/card-format";
import { todayIso } from "@rp/shared/format";
import { PLANNER_KEY } from "@rp/shared/planner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";

import { CardSearch, CardThumb } from "@/features/plan/card-search";
import { DateRow, OptionRow, SwitchRow, type Option } from "@/features/plan/controls";
import { dismiss, useCatalogCards } from "@/features/plan/data";
import { useMemberOptions } from "@/features/plan/spending-controls";
import { api } from "@/lib/api";
import { Button } from "@/ui/button";
import { haptic } from "@/ui/haptics";
import { Row, Section } from "@/ui/list";
import { Screen } from "@/ui/screen";
import { errorMessage } from "@/ui/states";
import { Txt } from "@/ui/text";
import { SPACE } from "@/ui/theme";

type ApplicationIn = components["schemas"]["ApplicationIn"];
type Result = ApplicationIn["result"];

const RESULTS: Option<Result>[] = [
  { value: "approved", label: "Approved" },
  { value: "pending", label: "Pending" },
  { value: "denied", label: "Denied" },
];

/** Presented as a form sheet by the tab stack layout. */
const SHEET = { title: "Add an application" };

export function AddApplicationScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ member?: string }>();
  const catalog = useCatalogCards();
  const memberOptions = useMemberOptions();
  const [card, setCard] = useState<CatalogCard | null>(null);
  const [typed, setTyped] = useState("");
  const [memberId, setMemberId] = useState(typeof params.member === "string" ? params.member : "");
  const [appliedOn, setAppliedOn] = useState(todayIso());
  const [result, setResult] = useState<Result>("approved");
  const [bonusPaid, setBonusPaid] = useState(false);
  const [bonusOn, setBonusOn] = useState(todayIso());

  const name = typed.trim();
  const valid = card !== null || name !== "";
  const dirty = card !== null || name !== "" || bonusPaid || result !== "approved";
  const add = useMutation({
    mutationFn: (body: ApplicationIn) => unwrap(api.POST("/api/v1/planner/applications", { body })),
    onSuccess: () => {
      haptic.success();
      void queryClient.invalidateQueries({ queryKey: PLANNER_KEY });
      dismiss(router);
    },
    onError: () => {
      haptic.error();
    },
  });
  const canSave = valid && !add.isPending;
  const submit = () => {
    if (!valid) return;
    add.mutate({
      member_id: memberId || null,
      card_slug: card?.slug ?? null,
      card_text: card ? null : name.slice(0, 200),
      applied_on: appliedOn,
      result,
      bonus_received_on: bonusPaid ? bonusOn : null,
    });
  };
  const cancel = () => {
    if (!dirty) {
      dismiss(router);
      return;
    }
    Alert.alert("Discard this application?", undefined, [
      { text: "Keep editing", style: "cancel" },
      {
        text: "Discard",
        style: "destructive",
        onPress: () => {
          dismiss(router);
        },
      },
    ]);
  };
  const options = useMemo(() => ({ ...SHEET, gestureEnabled: !dirty }), [dirty]);

  return (
    <>
      <Stack.Screen options={options} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button accessibilityLabel="Cancel" onPress={cancel}>
          Cancel
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          variant="done"
          accessibilityLabel="Add"
          disabled={!canSave}
          onPress={submit}
        >
          Add
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Screen>
        <Section
          title="Card"
          footer={
            card
              ? undefined
              : name
                ? `Not in the list? We'll save “${name}” as typed. No card numbers.`
                : "Search the catalog, or type the card's name. No card numbers."
          }
        >
          {card ? (
            <Row
              leading={<CardThumb card={card} />}
              title={card.name}
              subtitle={`${card.issuer} · ${feeText(card.annual_fee_cents)} a year`}
              accessory={
                <Button
                  title="Change"
                  variant="plain"
                  size="small"
                  onPress={() => {
                    setCard(null);
                  }}
                />
              }
            />
          ) : (
            <CardSearch
              cards={catalog.data?.cards ?? []}
              label="Card name"
              placeholder="Card name or issuer"
              onTextChange={setTyped}
              onPick={(picked) => {
                setCard(picked);
                setTyped("");
              }}
            />
          )}
        </Section>

        <Section>
          <DateRow label="Applied on" value={appliedOn} max={todayIso()} onChange={setAppliedOn} />
          <OptionRow<Result> label="Result" options={RESULTS} value={result} onChange={setResult} />
          {memberOptions.length > 0 ? (
            <OptionRow
              label="Who applied"
              options={memberOptions}
              value={memberId}
              onChange={setMemberId}
            />
          ) : null}
        </Section>

        <Section footer="Some issuers limit bonuses by when you last earned one.">
          <SwitchRow label="Sign-up bonus paid" value={bonusPaid} onChange={setBonusPaid} />
          {bonusPaid ? (
            <DateRow label="Paid on" value={bonusOn} max={todayIso()} onChange={setBonusOn} />
          ) : null}
        </Section>

        {add.isError ? (
          <Txt variant="footnote" color="destructive" accessibilityRole="alert" style={styles.pad}>
            {errorMessage(add.error)}
          </Txt>
        ) : null}
        <View style={styles.save}>
          <Button
            title="Add application"
            block
            size="large"
            disabled={!canSave}
            loading={add.isPending}
            onPress={submit}
          />
        </View>
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  pad: { paddingHorizontal: SPACE.lg },
  save: { marginTop: -SPACE.sm },
});
