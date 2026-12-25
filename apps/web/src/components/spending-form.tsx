"use client";

import { unwrap, type components } from "@rp/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type SyntheticEvent } from "react";

import { Field } from "@/components/auth-forms";
import { MerchantInput, type MerchantInfo } from "@/components/merchant-input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/auth";
import { applePayOption, applePayValue, billNote, paidWithApplePay } from "@rp/shared/apple-pay";
import { centsToInput, parseDollarsToCents, todayIso } from "@rp/shared/format";

export type Tx = components["schemas"]["TransactionOut"];
export type QuickAdd = components["schemas"]["QuickAddOut"];

export const TX_KEY = ["transactions"] as const;
export const QUICK_ADD_KEY = ["quick-add"] as const;

export const SELECT_CLASS =
  "h-9 w-full rounded-lg border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30";

export interface Draft {
  occurredOn: string;
  amount: string;
  kind: "purchase" | "refund";
  merchantText: string;
  merchantSlug: string | null;
  categorySlug: string;
  cardId: string;
  note: string;
  viaPortal: boolean;
  /** Paid with Apple Pay: the user's pick, or null to follow the card's setting. */
  applePay: boolean | null;
}

export function emptyDraft(): Draft {
  return {
    occurredOn: todayIso(),
    amount: "",
    kind: "purchase",
    merchantText: "",
    merchantSlug: null,
    categorySlug: "",
    cardId: "",
    note: "",
    viaPortal: false,
    applePay: null,
  };
}

export function draftFromTx(tx: Tx): Draft {
  return {
    occurredOn: tx.occurred_on,
    amount: centsToInput(tx.amount_cents),
    kind: tx.kind,
    merchantText: tx.merchant_text,
    merchantSlug: tx.merchant?.slug ?? null,
    categorySlug: tx.category.slug,
    cardId: tx.card?.id ?? "",
    note: tx.note ?? "",
    viaPortal: tx.via_portal,
    applePay: tx.paid_with_apple_pay,
  };
}

export function draftFromQuickAdd(q: QuickAdd): Draft {
  return {
    ...emptyDraft(),
    amount: q.default_amount_cents == null ? "" : centsToInput(q.default_amount_cents),
    merchantText: q.merchant_text,
    merchantSlug: q.merchant?.slug ?? null,
    categorySlug: q.category.slug,
    cardId: q.card?.id ?? "",
  };
}

function useLists() {
  const categories = useQuery({
    queryKey: ["catalog", "categories"],
    queryFn: () => unwrap(api.GET("/api/v1/catalog/categories")),
    staleTime: 10 * 60_000,
  });
  const wallet = useQuery({
    queryKey: ["wallet", "cards"],
    queryFn: () => unwrap(api.GET("/api/v1/wallet/cards")),
  });
  return { categories: categories.data ?? [], cards: wallet.data?.cards ?? [] };
}

/** Add (no `editing`) or edit a transaction. `seed` pre-fills the form (quick-add). */
export function SpendingForm({
  editing,
  seed,
  onDone,
}: {
  editing?: Tx;
  seed?: Draft;
  onDone?: () => void;
}) {
  const queryClient = useQueryClient();
  const { categories, cards } = useLists();
  const [draft, setDraft] = useState<Draft>(
    () => seed ?? (editing ? draftFromTx(editing) : emptyDraft()),
  );
  const [errors, setErrors] = useState<Partial<Record<keyof Draft, string>>>({});
  const [saveAsQuickAdd, setSaveAsQuickAdd] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const set = (patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...patch }));
  };

  const selectedCard = cards.find((c) => c.id === draft.cardId);
  const applePay = applePayOption(selectedCard, draft.categorySlug, categories);

  const mutation = useMutation({
    mutationFn: async (amountCents: number) => {
      const common = {
        occurred_on: draft.occurredOn,
        amount_cents: amountCents,
        kind: draft.kind,
        merchant_slug: draft.merchantSlug,
        merchant_text: draft.merchantText,
        category_slug: draft.categorySlug || null,
        user_card_id: draft.cardId || null,
        note: draft.note.trim() || null,
        via_portal: draft.viaPortal,
        paid_with_apple_pay: paidWithApplePay(applePay, draft.applePay),
      };
      const tx = editing
        ? await unwrap(
            api.PATCH("/api/v1/transactions/{transaction_id}", {
              params: { path: { transaction_id: editing.id } },
              body: common,
            }),
          )
        : await unwrap(
            api.POST("/api/v1/transactions", {
              body: { ...common, source: seed ? "quick_add" : "manual" },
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
    onSuccess: async (tx) => {
      await queryClient.invalidateQueries({ queryKey: TX_KEY });
      await queryClient.invalidateQueries({ queryKey: QUICK_ADD_KEY });
      if (editing) {
        onDone?.();
        return;
      }
      setSaved(`Saved: ${tx.merchant_text} (${tx.category.name}).`);
      setSaveAsQuickAdd(false);
      setDraft((d) => ({ ...emptyDraft(), occurredOn: d.occurredOn, cardId: d.cardId }));
      onDone?.();
    },
  });

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaved(null);
    const amount = parseDollarsToCents(draft.amount);
    const next: typeof errors = {};
    if (amount == null || amount <= 0) next.amount = "Enter an amount like 42.50.";
    if (!draft.merchantText.trim()) next.merchantText = "Enter a merchant.";
    if (!draft.occurredOn) next.occurredOn = "Pick a date.";
    setErrors(next);
    if (Object.keys(next).length > 0 || amount == null) return;
    mutation.mutate(amount);
  };

  const openCards = cards.filter((c) => c.status === "open" || c.id === draft.cardId);
  const id = editing ? `edit-${editing.id}` : "add";

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <fieldset className="flex gap-4 text-sm">
        <legend className="sr-only">Purchase or refund</legend>
        {(["purchase", "refund"] as const).map((k) => (
          <label key={k} className="flex items-center gap-2">
            <input
              type="radio"
              name={`${id}-kind`}
              checked={draft.kind === k}
              onChange={() => {
                set({ kind: k });
              }}
            />
            {k === "purchase" ? "Purchase" : "Refund"}
          </label>
        ))}
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          name="occurred_on"
          label="Date"
          type="date"
          max={todayIso()}
          value={draft.occurredOn}
          error={errors.occurredOn}
          onChange={(e) => {
            set({ occurredOn: e.target.value });
          }}
        />
        <Field
          name="amount"
          label="Amount ($)"
          inputMode="decimal"
          placeholder="0.00"
          value={draft.amount}
          error={errors.amount}
          onChange={(e) => {
            set({ amount: e.target.value });
          }}
        />
      </div>
      <MerchantInput
        value={draft.merchantText}
        error={errors.merchantText}
        onChange={(text) => {
          // Typing again unlinks the catalog merchant (the API re-links exact names).
          set({ merchantText: text, merchantSlug: null });
        }}
        onPick={(m: MerchantInfo) => {
          set({
            merchantText: m.name,
            merchantSlug: m.slug,
            categorySlug: m.default_category.slug,
          });
        }}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-category`}>Category</Label>
          <select
            id={`${id}-category`}
            className={SELECT_CLASS}
            value={draft.categorySlug}
            onChange={(e) => {
              set({ categorySlug: e.target.value });
            }}
          >
            <option value="">From the merchant</option>
            {categories.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-card`}>Card used</Label>
          <select
            id={`${id}-card`}
            className={SELECT_CLASS}
            value={draft.cardId}
            onChange={(e) => {
              // A new card starts from its own Apple Pay setting.
              set({ cardId: e.target.value, applePay: null });
            }}
          >
            <option value="">Unknown card</option>
            {openCards.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nickname ? `${c.nickname} · ${c.card.name}` : c.card.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <Field
        name="note"
        label="Note (optional)"
        maxLength={1000}
        value={draft.note}
        onChange={(e) => {
          set({ note: e.target.value });
        }}
      />
      {applePay.kind === "choose" ? (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={applePayValue(applePay, draft.applePay)}
            onChange={(e) => {
              set({ applePay: e.target.checked });
            }}
          />
          Paid with Apple Pay (this card&apos;s Apple Pay rates apply)
        </label>
      ) : applePay.kind === "bill" ? (
        <p className="text-sm text-muted-foreground">{billNote(applePay)}</p>
      ) : null}
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={draft.viaPortal}
          onChange={(e) => {
            set({ viaPortal: e.target.checked });
          }}
        />
        Booked through the card&apos;s travel portal (e.g. Chase Travel, Capital One Travel)
      </label>
      {!editing ? (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={saveAsQuickAdd}
            onChange={(e) => {
              setSaveAsQuickAdd(e.target.checked);
            }}
          />
          Also save as a quick-add button
        </label>
      ) : null}
      {mutation.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(mutation.error)}
        </p>
      ) : null}
      {saved ? (
        <p role="status" className="text-sm">
          {saved}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" disabled={mutation.isPending}>
          {editing ? "Save changes" : mutation.isPending ? "Saving…" : "Add spending"}
        </Button>
        {onDone && editing ? (
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}
