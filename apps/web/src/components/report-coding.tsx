"use client";

import { unwrap } from "@rp/api-client";
import { useMutation, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useId, useState, type SyntheticEvent } from "react";

import { Field } from "@/components/auth-forms";
import { MerchantInput } from "@/components/merchant-input";
import { SELECT_CLASS } from "@/components/spending-form";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { WALLET_KEY } from "@/components/wallet-panel";
import { api } from "@/lib/api";
import { errorMessage, parseForm, useMe, type FieldErrors } from "@/lib/auth";
import { todayIso } from "@rp/shared/format";
import { codingReportSchema, NOTE_MAX, orNull } from "@rp/shared/reports";

interface MerchantRef {
  slug: string;
  name: string;
}

/**
 * "Report how this coded": the category a purchase at a merchant actually earned on a
 * card in your wallet. Reporting the same merchant and card again updates your report.
 */
export function ReportCodingForm({
  merchant,
  userCardId,
  occurredOn,
  onDone,
}: {
  merchant?: MerchantRef | null;
  userCardId?: string | null;
  occurredOn?: string;
  onDone: () => void;
}) {
  const id = useId();
  const me = useMe();
  const [picked, setPicked] = useState<MerchantRef | null>(merchant ?? null);
  const [merchantText, setMerchantText] = useState(merchant?.name ?? "");
  const [errors, setErrors] = useState<FieldErrors>({});
  const wallet = useQuery({
    queryKey: WALLET_KEY,
    queryFn: () => unwrap(api.GET("/api/v1/wallet/cards")),
    enabled: me.data != null,
  });
  const categories = useQuery({
    queryKey: ["catalog", "categories"],
    queryFn: () => unwrap(api.GET("/api/v1/catalog/categories")),
    staleTime: 10 * 60_000,
  });
  const send = useMutation({
    mutationFn: (body: {
      merchant_slug: string;
      user_card_id: string;
      observed_category: string;
      observed_multiplier: string;
      occurred_on: string;
      note: string;
    }) =>
      unwrap(
        api.POST("/api/v1/reports/merchant", {
          body: {
            merchant_slug: body.merchant_slug,
            user_card_id: body.user_card_id,
            observed_category: body.observed_category,
            observed_multiplier: orNull(body.observed_multiplier),
            occurred_on: orNull(body.occurred_on),
            note: orNull(body.note),
          },
        }),
      ),
  });

  if (me.data === null) {
    return (
      <p className="text-sm">
        <Link href="/login" className="underline">
          Sign in
        </Link>{" "}
        to report how a purchase coded.
      </p>
    );
  }
  if (send.isSuccess) {
    return (
      <div className="flex flex-col gap-2 text-sm" role="status">
        <p>
          {send.data.updated_existing
            ? "We updated your earlier report."
            : "Thanks. A moderator will review your report."}
        </p>
        <div>
          <Button size="sm" variant="ghost" onClick={onDone}>
            Close
          </Button>
        </div>
      </div>
    );
  }

  const cards = (wallet.data?.cards ?? []).filter((c) => c.status === "open");
  const onSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    form.set("merchant_slug", picked?.slug ?? "");
    const parsed = parseForm(codingReportSchema, form);
    if (parsed.errors) {
      setErrors(parsed.errors);
      return;
    }
    setErrors({});
    send.mutate(parsed.data);
  };

  return (
    <form
      noValidate
      onSubmit={onSubmit}
      aria-label="Report how this coded"
      className="flex flex-col gap-3 text-sm"
    >
      {merchant ? (
        <p>
          Merchant: <span className="font-medium">{merchant.name}</span>
        </p>
      ) : (
        <MerchantInput
          value={merchantText}
          onChange={(text) => {
            setMerchantText(text);
            setPicked(null);
          }}
          onPick={(m) => {
            setPicked({ slug: m.slug, name: m.name });
            setMerchantText(m.name);
          }}
          error={errors.merchant_slug}
        />
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-card`}>Card used</Label>
          <select
            id={`${id}-card`}
            name="user_card_id"
            defaultValue={userCardId ?? ""}
            className={SELECT_CLASS}
            aria-invalid={errors.user_card_id ? true : undefined}
            aria-describedby={errors.user_card_id ? `${id}-card-error` : undefined}
          >
            <option value="">Choose a card</option>
            {cards.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nickname ?? c.card.name}
              </option>
            ))}
          </select>
          {errors.user_card_id ? (
            <p id={`${id}-card-error`} className="text-destructive">
              {errors.user_card_id}
            </p>
          ) : null}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-category`}>It earned as</Label>
          <select
            id={`${id}-category`}
            name="observed_category"
            defaultValue=""
            className={SELECT_CLASS}
            aria-invalid={errors.observed_category ? true : undefined}
            aria-describedby={errors.observed_category ? `${id}-category-error` : undefined}
          >
            <option value="">Choose a category</option>
            {(categories.data ?? []).map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.name}
              </option>
            ))}
          </select>
          {errors.observed_category ? (
            <p id={`${id}-category-error`} className="text-destructive">
              {errors.observed_category}
            </p>
          ) : null}
        </div>
        <Field
          name="observed_multiplier"
          label="Rate you earned (optional)"
          inputMode="decimal"
          placeholder="e.g. 3"
          hint="Points or percent back per dollar, from your statement."
          error={errors.observed_multiplier}
        />
        <Field
          name="occurred_on"
          label="Purchase date (optional)"
          type="date"
          max={todayIso()}
          defaultValue={occurredOn ?? ""}
        />
      </div>
      <Field
        name="note"
        label="Note (optional)"
        maxLength={NOTE_MAX}
        placeholder="e.g. Shown as 'Restaurants' on my statement"
        error={errors.note}
      />
      {send.isError ? (
        <p role="alert" className="text-destructive">
          {errorMessage(send.error)}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={send.isPending}>
          {send.isPending ? "Sending…" : "Send report"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
