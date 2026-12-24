/**
 * "Report how this coded" (web: report-coding.tsx), as a form sheet: the category a
 * purchase at a merchant actually earned on a card in your wallet. Reporting the same
 * merchant and card again updates your earlier report.
 *
 * Params: `merchant` (slug) and `name`, and optionally `card` (user card id) and `on`
 * (purchase date), from a Spending row or a merchant page.
 */
import { unwrap } from "@rp/api-client";
import { todayIso } from "@rp/shared/format";
import { codingReportSchema, NOTE_MAX, orNull } from "@rp/shared/reports";
import { useMutation } from "@tanstack/react-query";
import { useLocalSearchParams, type Href } from "expo-router";
import { useState } from "react";
import { Alert } from "react-native";

import { DateRow, OptionRow } from "@/features/plan/controls";
import { CardChooser, SheetToolbar, useSheetGuard } from "@/features/spending/form";
import { routeHref } from "@/lib/links";
import { useCategories, useWallet } from "@/features/spending/queries";
import { api } from "@/lib/api";
import { Field } from "@/ui/field";
import { haptic } from "@/ui/haptics";
import { Row, Section } from "@/ui/list";
import { Screen } from "@/ui/screen";
import { EmptyState, errorMessage } from "@/ui/states";
import { Txt } from "@/ui/text";

type Params = Partial<Record<"merchant" | "name" | "card" | "on", string>>;

/** The href that opens this sheet (`route` is the stack's sheet name). */
export function reportHref(
  route: "/report-purchase" | "/report-merchant",
  merchant: { slug: string; name: string },
  extra: { card?: string | null; on?: string } = {},
): Href {
  const params = new URLSearchParams({ merchant: merchant.slug, name: merchant.name });
  if (extra.card) params.set("card", extra.card);
  if (extra.on) params.set("on", extra.on);
  return routeHref(`${route}?${params.toString()}`);
}

export function ReportCodingScreen() {
  const params = useLocalSearchParams<Params>();
  const wallet = useWallet();
  const categories = useCategories();
  const [cardId, setCardId] = useState(params.card ?? "");
  const [category, setCategory] = useState("");
  const [multiplier, setMultiplier] = useState("");
  const [occurredOn, setOccurredOn] = useState(params.on ?? todayIso());
  const [note, setNote] = useState("");
  const slug = params.merchant ?? "";
  const values = {
    merchant_slug: slug,
    user_card_id: cardId,
    observed_category: category,
    observed_multiplier: multiplier,
    occurred_on: occurredOn,
    note,
  };
  const parsed = codingReportSchema.safeParse(values);
  const fieldError = (name: keyof typeof values): string | null =>
    parsed.success ? null : (parsed.error.issues.find((i) => i.path[0] === name)?.message ?? null);
  const dirty =
    category !== "" || multiplier !== "" || note !== "" || cardId !== (params.card ?? "");
  const guard = useSheetGuard(dirty);
  const send = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST("/api/v1/reports/merchant", {
          body: {
            merchant_slug: slug,
            user_card_id: cardId,
            observed_category: category,
            observed_multiplier: orNull(multiplier),
            occurred_on: orNull(occurredOn),
            note: orNull(note),
          },
        }),
      ),
    onSuccess: (data) => {
      haptic.success();
      Alert.alert(
        "Report sent",
        data.updated_existing
          ? "We updated your earlier report."
          : "Thanks. A moderator will review your report.",
      );
      guard.finish();
    },
    onError: () => {
      haptic.error();
    },
  });

  if (!slug) {
    return (
      <Screen>
        <EmptyState
          icon={{ ios: "questionmark.circle", android: "help" }}
          title="No merchant to report"
          message="Open a purchase or a merchant page, then report how it coded."
        />
      </Screen>
    );
  }
  const cards = (wallet.data?.cards ?? []).filter((c) => c.status === "open");
  const multiplierError = multiplier !== "" ? fieldError("observed_multiplier") : null;
  const noteError = note !== "" ? fieldError("note") : null;
  return (
    <>
      <SheetToolbar
        onCancel={guard.cancel}
        onSave={() => {
          if (parsed.success) send.mutate();
        }}
        saveLabel="Send"
        canSave={parsed.success && !send.isPending}
      />
      <Screen>
        <Section footer="The category your statement shows for this purchase. A moderator checks reports before anything changes.">
          <Row title="Merchant" detail={params.name ?? slug} />
        </Section>
        <Section title="Card used">
          {cards.length > 0 ? (
            <CardChooser cards={cards} value={cardId} onChange={setCardId} allowUnknown={false} />
          ) : (
            <Row title="Add a card to your wallet first" />
          )}
        </Section>
        <Section title="What it earned">
          <OptionRow
            label="It earned as"
            value={category}
            options={[
              { value: "", label: "Choose a category" },
              ...(categories.data ?? []).map((c) => ({ value: c.slug, label: c.name })),
            ]}
            onChange={setCategory}
          />
          <Field
            label="Rate earned"
            placeholder="Optional, e.g. 3"
            keyboardType="decimal-pad"
            value={multiplier}
            error={multiplierError}
            onChangeText={setMultiplier}
          />
          <DateRow
            label="Purchase date"
            value={occurredOn}
            max={todayIso()}
            onChange={setOccurredOn}
          />
          <Field
            label="Note"
            placeholder="Optional, e.g. 'Restaurants'"
            value={note}
            maxLength={NOTE_MAX}
            error={noteError}
            onChangeText={setNote}
          />
        </Section>
        {send.isError ? (
          <Txt variant="footnote" color="destructive" accessibilityLiveRegion="polite">
            {errorMessage(send.error)}
          </Txt>
        ) : null}
      </Screen>
    </>
  );
}
