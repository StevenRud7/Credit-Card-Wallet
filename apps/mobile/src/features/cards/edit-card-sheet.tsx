/** Edit a wallet card's details, or close it (web: EditCard in card-hub). */
import { unwrap, type components } from "@rp/api-client";
import { todayIso } from "@rp/shared/format";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { StyleSheet } from "react-native";

import { FormSheet, InlineError } from "@/features/cards/form";
import { DateRow, OptionRow } from "@/features/plan/controls";
import {
  afterEdit,
  NO_NUMBERS_HINT,
  useHouseholdMembers,
  type Status,
  type WalletCard,
} from "@/features/cards/wallet-data";
import { api } from "@/lib/api";
import { Field } from "@/ui/field";
import { haptic } from "@/ui/haptics";
import { Section } from "@/ui/list";
import { Segmented } from "@/ui/segmented";
import { errorMessage } from "@/ui/states";
import { SPACE } from "@/ui/theme";

const STATUSES: { value: Status; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "closed", label: "Closed" },
  { value: "product_changed", label: "Changed" },
];

export function EditCardSheet({
  item,
  visible,
  closing,
  onClose,
}: {
  item: WalletCard;
  visible: boolean;
  /** Opened from "Close card": start with the status set to Closed, dated today. */
  closing?: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const members = useHouseholdMembers().data?.members ?? [];
  const start = {
    openedOn: item.opened_on,
    status: closing ? ("closed" as Status) : item.status,
    closedOn: item.closed_on ?? (closing ? todayIso() : null),
    nickname: item.nickname ?? "",
    notes: item.notes ?? "",
    memberId: item.member.id,
  };
  const [form, setForm] = useState(start);
  const dirty = JSON.stringify(form) !== JSON.stringify(start) || Boolean(closing);
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
  };
  const save = useMutation({
    mutationFn: (body: components["schemas"]["WalletCardUpdate"]) =>
      unwrap(
        api.PATCH("/api/v1/wallet/cards/{user_card_id}", {
          params: { path: { user_card_id: item.id } },
          body,
        }),
      ),
    onSuccess: async () => {
      haptic.success();
      await afterEdit(queryClient);
      onClose();
    },
    onError: () => {
      haptic.error();
    },
  });
  const needsDate = form.status !== "open" && !form.closedOn;
  return (
    <FormSheet
      visible={visible}
      title={closing ? "Close card" : "Edit card"}
      onClose={onClose}
      dirty={dirty}
      saveLabel={closing ? "Close card" : "Save"}
      canSave={!needsDate}
      saving={save.isPending}
      onSave={() => {
        save.mutate({
          opened_on: form.openedOn,
          status: form.status,
          closed_on: form.status === "open" ? null : form.closedOn,
          nickname: form.nickname.trim() === "" ? null : form.nickname.trim(),
          notes: form.notes.trim() === "" ? null : form.notes.trim(),
          member_id: form.memberId,
        });
      }}
    >
      <Section
        title="Status"
        kind="content"
        footer={
          form.status === "open"
            ? "Closed it? Set the status to Closed: its history stays and past spending is still scored with it."
            : "Its history stays: past spending is scored with the cards you had then."
        }
      >
        <Segmented
          label="Status"
          options={STATUSES}
          value={form.status}
          onChange={(next) => {
            set("status", next);
            if (next !== "open" && !form.closedOn) set("closedOn", todayIso());
          }}
        />
      </Section>
      <Section title="Dates">
        <DateRow
          label="Opened on"
          value={form.openedOn}
          max={todayIso()}
          onChange={(iso) => {
            set("openedOn", iso);
          }}
        />
        {form.status !== "open" ? (
          <DateRow
            label={form.status === "closed" ? "Closed on" : "Changed on"}
            value={form.closedOn ?? todayIso()}
            min={form.openedOn}
            max={todayIso()}
            onChange={(iso) => {
              set("closedOn", iso);
            }}
          />
        ) : null}
      </Section>
      <Section title="About" footer={NO_NUMBERS_HINT}>
        <Field
          label="Nickname"
          placeholder="Optional"
          value={form.nickname}
          maxLength={100}
          onChangeText={(t) => {
            set("nickname", t);
          }}
        />
        <Field
          label="Notes"
          stacked
          multiline
          placeholder="Optional"
          value={form.notes}
          maxLength={2000}
          style={styles.notes}
          onChangeText={(t) => {
            set("notes", t);
          }}
        />
      </Section>
      {members.length > 1 ? (
        <Section title="Held by" footer="Its spending and bills move with it.">
          <OptionRow
            label="Household member"
            options={members.map((m) => ({
              value: m.id,
              label: m.is_primary ? `${m.name} (you)` : m.name,
            }))}
            value={form.memberId}
            onChange={(id) => {
              set("memberId", id);
            }}
          />
        </Section>
      ) : null}
      {save.isError ? <InlineError message={errorMessage(save.error)} /> : null}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  notes: { minHeight: 66, paddingBottom: SPACE.sm, textAlignVertical: "top" },
});
