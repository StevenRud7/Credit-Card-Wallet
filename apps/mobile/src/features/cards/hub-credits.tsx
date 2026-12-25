/** A card's statement credits: meters and marking what you used (web: CardCreditsView). */
import { unwrap, type components } from "@rp/api-client";
import { centsToInput, formatDate, formatUsd, parseDollarsToCents } from "@rp/shared/format";
import { frequencyText, percentOf } from "@rp/shared/trackers";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { FormSheet, InlineError } from "@/features/cards/form";
import { afterCreditUsage } from "@/features/cards/wallet-data";
import { Reasons } from "@/features/plan/controls";
import { api } from "@/lib/api";
import { creditsKey } from "@/lib/keys";
import { Badge, Meter } from "@/ui/badge";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { haptic } from "@/ui/haptics";
import { Row, Section } from "@/ui/list";
import { EmptyState, errorMessage, QueryView } from "@/ui/states";
import { Txt } from "@/ui/text";
import { SPACE } from "@/ui/theme";

type Credit = components["schemas"]["CreditOut"];

interface Editing {
  credit: Credit;
  periodStart: string;
  periodLabel: string;
  usedCents: number;
}

function useSaveUsage(cardId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      credit,
      periodStart,
      used,
    }: {
      credit: Credit;
      periodStart: string;
      used: number;
    }) =>
      unwrap(
        api.PUT("/api/v1/cards/{user_card_id}/credits/{credit_key}/usage", {
          params: { path: { user_card_id: cardId, credit_key: credit.key } },
          body: { used_cents: used, period_start: periodStart },
        }),
      ),
    onSuccess: async (data) => {
      haptic.success();
      queryClient.setQueryData(creditsKey(cardId), data);
      await afterCreditUsage(queryClient, cardId);
    },
    onError: () => {
      haptic.error();
    },
  });
}

function UsageSheet({
  cardId,
  editing,
  onClose,
}: {
  cardId: string;
  editing: Editing;
  onClose: () => void;
}) {
  const save = useSaveUsage(cardId);
  const start = centsToInput(editing.usedCents);
  const [text, setText] = useState(start);
  const cents = parseDollarsToCents(text);
  const max = editing.credit.amount_cents;
  const problem =
    cents == null
      ? "Enter an amount like 7.50."
      : cents > max
        ? `At most ${formatUsd(max)}.`
        : null;
  return (
    <FormSheet
      visible
      title={editing.credit.name}
      onClose={onClose}
      dirty={text !== start}
      canSave={problem === null}
      saving={save.isPending}
      onSave={() => {
        if (cents == null) return;
        save.mutate(
          { credit: editing.credit, periodStart: editing.periodStart, used: cents },
          { onSuccess: onClose },
        );
      }}
    >
      <Section
        title={editing.periodLabel}
        footer={`Up to ${formatUsd(max)}. Credits left unused when a period ends count as missed value.`}
      >
        <Field
          label="Used ($)"
          value={text}
          onChangeText={setText}
          keyboardType="decimal-pad"
          inputMode="decimal"
          autoFocus
          selectTextOnFocus
          error={text.trim() === "" ? null : problem}
        />
      </Section>
      <Button
        title={`Used it all (${formatUsd(max)})`}
        variant="tinted"
        block
        onPress={() => {
          setText(centsToInput(max));
        }}
      />
      {save.isError ? <InlineError message={errorMessage(save.error)} /> : null}
    </FormSheet>
  );
}

function CreditBlock({
  cardId,
  credit,
  onEdit,
}: {
  cardId: string;
  credit: Credit;
  onEdit: (e: Editing) => void;
}) {
  const [showHistory, setShowHistory] = useState(false);
  const save = useSaveUsage(cardId);
  const pct = percentOf(credit.used_cents, credit.amount_cents);
  const usedAll = credit.used_cents >= credit.amount_cents;
  return (
    <Section
      title={credit.name}
      prominent
      action={credit.locked ? <Badge label="Locked" /> : null}
      footer={`${formatUsd(credit.amount_cents)} ${frequencyText(credit.frequency, credit.every_n_years)}${credit.reset_basis === "cardmember_year" ? ", counted from your card anniversary" : ""}. Resets ${formatDate(credit.next_reset)}.`}
    >
      <View style={styles.meter}>
        <View style={styles.meterText}>
          <Txt variant="subheadline" numeric>
            {formatUsd(credit.used_cents)} used
          </Txt>
          <Txt variant="subheadline" numeric color="secondaryLabel">
            {formatUsd(credit.left_cents)} left
          </Txt>
        </View>
        <Meter
          value={pct}
          label={`${credit.name}: ${formatUsd(credit.used_cents)} of ${formatUsd(credit.amount_cents)} used`}
          tone={usedAll ? "success" : "tint"}
        />
        <Reasons lines={credit.reasons} />
      </View>
      {credit.locked ? null : (
        <Row
          title="Mark what you used…"
          onPress={() => {
            onEdit({
              credit,
              periodStart: credit.period_start,
              periodLabel: "This period",
              usedCents: credit.used_cents,
            });
          }}
        />
      )}
      {credit.locked || usedAll ? null : (
        <Row
          title="Used it all"
          disabled={save.isPending}
          accessibilityHint={`Marks ${formatUsd(credit.amount_cents)} as used this period`}
          onPress={() => {
            save.mutate({
              credit,
              periodStart: credit.period_start,
              used: credit.amount_cents,
            });
          }}
        />
      )}
      {credit.history.length > 0 ? (
        <Row
          title={showHistory ? "Hide past periods" : "Past periods"}
          onPress={() => {
            setShowHistory((v) => !v);
          }}
        />
      ) : null}
      {showHistory
        ? credit.history.map((h) => {
            const label = `${formatDate(h.period_start)} to ${formatDate(h.period_end)}`;
            return (
              <Row
                key={h.period_start}
                title={label}
                subtitle={
                  h.locked
                    ? "Locked"
                    : `${formatUsd(h.used_cents)} used, ${formatUsd(h.left_cents)} unused`
                }
                accessory={h.locked ? undefined : "chevron"}
                onPress={
                  h.locked
                    ? undefined
                    : () => {
                        onEdit({
                          credit,
                          periodStart: h.period_start,
                          periodLabel: label,
                          usedCents: h.used_cents,
                        });
                      }
                }
              />
            );
          })
        : null}
      {save.isError ? <InlineError message={errorMessage(save.error)} /> : null}
    </Section>
  );
}

export function HubCredits({ id }: { id: string }) {
  const [editing, setEditing] = useState<Editing | null>(null);
  const query = useQuery({
    queryKey: creditsKey(id),
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/cards/{user_card_id}/credits", {
          params: { path: { user_card_id: id } },
        }),
      ),
  });
  return (
    <QueryView query={query}>
      {(data) =>
        data.credits.length === 0 ? (
          <EmptyState
            icon={{ ios: "ticket", android: "confirmation_number" }}
            title="No statement credits"
            message="This card doesn't come with statement credits, so there's nothing to track here."
          />
        ) : (
          <>
            <Txt variant="subheadline" color="secondaryLabel">
              Mark what you used each period. Credits left unused when a period ends count as missed
              value on Home.
            </Txt>
            {data.credits.map((c) => (
              <CreditBlock key={c.key} cardId={id} credit={c} onEdit={setEditing} />
            ))}
            {editing ? (
              <UsageSheet
                key={`${editing.credit.key}-${editing.periodStart}`}
                cardId={id}
                editing={editing}
                onClose={() => {
                  setEditing(null);
                }}
              />
            ) : null}
          </>
        )
      }
    </QueryView>
  );
}

const styles = StyleSheet.create({
  meter: { padding: SPACE.lg, gap: SPACE.sm },
  meterText: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    columnGap: SPACE.md,
  },
});
