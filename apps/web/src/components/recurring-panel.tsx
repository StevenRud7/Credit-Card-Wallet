"use client";

import { unwrap, type components } from "@rp/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type SyntheticEvent } from "react";

import { Field } from "@/components/auth-forms";
import { MerchantInput } from "@/components/merchant-input";
import { SELECT_CLASS, TX_KEY } from "@/components/spending-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { errorMessage, formText } from "@/lib/auth";
import { centsToInput, formatDate, formatUsd, parseDollarsToCents, todayIso } from "@/lib/format";

type Bill = components["schemas"]["RecurringOut"];
type Frequency = Bill["frequency"];

export const RECURRING_KEY = ["recurring"] as const;

export const FREQUENCY_LABEL: Record<Frequency, string> = {
  weekly: "Weekly",
  biweekly: "Every 2 weeks",
  monthly: "Monthly",
  quarterly: "Every 3 months",
  annually: "Yearly",
};

function useWalletAndCategories() {
  const wallet = useQuery({
    queryKey: ["wallet", "cards"],
    queryFn: () => unwrap(api.GET("/api/v1/wallet/cards")),
  });
  const categories = useQuery({
    queryKey: ["catalog", "categories"],
    queryFn: () => unwrap(api.GET("/api/v1/catalog/categories")),
    staleTime: 10 * 60_000,
  });
  return {
    cards: (wallet.data?.cards ?? []).filter((c) => c.status === "open"),
    categories: categories.data ?? [],
  };
}

function useInvalidate() {
  const queryClient = useQueryClient();
  return async () => {
    await queryClient.invalidateQueries({ queryKey: RECURRING_KEY });
    await queryClient.invalidateQueries({ queryKey: TX_KEY });
  };
}

function AddBill() {
  const invalidate = useInvalidate();
  const { cards, categories } = useWalletAndCategories();
  const [merchantText, setMerchantText] = useState("");
  const [merchantSlug, setMerchantSlug] = useState<string | null>(null);
  const [categorySlug, setCategorySlug] = useState("");
  const [frequency, setFrequency] = useState<Frequency>("monthly");
  const [cardId, setCardId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: (body: components["schemas"]["RecurringIn"]) =>
      unwrap(api.POST("/api/v1/recurring", { body })),
    onSuccess: async () => {
      await invalidate();
      setMerchantText("");
      setMerchantSlug(null);
      setCategorySlug("");
    },
  });
  const onSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const amount = parseDollarsToCents(formText(form, "amount"));
    if (amount == null || amount <= 0) {
      setError("Enter an amount like 15.99.");
      return;
    }
    if (!merchantText.trim()) {
      setError("Enter a merchant.");
      return;
    }
    setError(null);
    add.mutate({
      merchant_slug: merchantSlug,
      merchant_text: merchantText,
      category_slug: categorySlug || null,
      amount_cents: amount,
      frequency,
      first_charge_on: formText(form, "first_charge_on") || todayIso(),
      user_card_id: cardId || null,
    });
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 className="text-base font-semibold">Add a recurring bill</h2>
        </CardTitle>
        <CardDescription>
          Subscriptions and bills log themselves on each charge date. A first charge date in the
          past adds the charges since then (up to 2 years).
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
          <MerchantInput
            value={merchantText}
            onChange={(t) => {
              setMerchantText(t);
              setMerchantSlug(null);
            }}
            onPick={(m) => {
              setMerchantText(m.name);
              setMerchantSlug(m.slug);
              setCategorySlug(m.default_category.slug);
            }}
          />
          <div className="grid gap-4 sm:grid-cols-3">
            <Field name="amount" label="Amount ($)" inputMode="decimal" placeholder="0.00" />
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="bill-frequency">How often</Label>
              <select
                id="bill-frequency"
                className={SELECT_CLASS}
                value={frequency}
                onChange={(e) => {
                  setFrequency(e.target.value as Frequency);
                }}
              >
                {Object.entries(FREQUENCY_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <Field
              name="first_charge_on"
              label="First charge"
              type="date"
              defaultValue={todayIso()}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="bill-category">Category</Label>
              <select
                id="bill-category"
                className={SELECT_CLASS}
                value={categorySlug}
                onChange={(e) => {
                  setCategorySlug(e.target.value);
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
              <Label htmlFor="bill-card">Charged to</Label>
              <select
                id="bill-card"
                className={SELECT_CLASS}
                value={cardId}
                onChange={(e) => {
                  setCardId(e.target.value);
                }}
              >
                <option value="">Unknown card</option>
                {cards.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nickname ? `${c.nickname} · ${c.card.name}` : c.card.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {error || add.isError ? (
            <p role="alert" className="text-sm text-destructive">
              {error ?? errorMessage(add.error)}
            </p>
          ) : null}
          <div>
            <Button type="submit" disabled={add.isPending}>
              {add.isPending ? "Adding…" : "Add bill"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function BillItem({ bill }: { bill: Bill }) {
  const invalidate = useInvalidate();
  const { cards } = useWalletAndCategories();
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [amount, setAmount] = useState(centsToInput(bill.amount_cents));
  const [cardId, setCardId] = useState(bill.card?.id ?? "");
  const update = useMutation({
    mutationFn: (body: components["schemas"]["RecurringUpdate"]) =>
      unwrap(
        api.PATCH("/api/v1/recurring/{bill_id}", { params: { path: { bill_id: bill.id } }, body }),
      ),
    onSuccess: async () => {
      await invalidate();
      setEditing(false);
    },
  });
  const remove = useMutation({
    mutationFn: () =>
      unwrap(api.DELETE("/api/v1/recurring/{bill_id}", { params: { path: { bill_id: bill.id } } })),
    onSuccess: invalidate,
  });
  const advice = bill.advice;
  return (
    <li className={`flex flex-col gap-2 rounded-xl border p-4 ${bill.active ? "" : "opacity-70"}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <span className="font-medium">{bill.merchant_text}</span>{" "}
          <span className="text-sm text-muted-foreground">· {bill.category.name}</span>
        </div>
        <div className="text-right">
          <span className="font-medium tabular-nums">{formatUsd(bill.amount_cents)}</span>{" "}
          <span className="text-sm text-muted-foreground">
            {FREQUENCY_LABEL[bill.frequency].toLowerCase()}
          </span>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        {bill.active ? (
          <span>Next charge {formatDate(bill.next_charge_on)}</span>
        ) : (
          <Badge variant="outline">Paused</Badge>
        )}
        <span>· {bill.card ? (bill.card.nickname ?? bill.card.name) : "Unknown card"}</span>
      </div>
      {advice ? (
        <div
          role="note"
          className="flex flex-wrap items-center gap-3 rounded-lg border border-warning p-3 text-sm"
        >
          <p className="flex-1">
            <span className="font-medium">Better card available:</span> {advice.reason} About{" "}
            {formatUsd(advice.yearly_gain_cents)} more a year.
          </p>
          <Button
            size="sm"
            disabled={update.isPending}
            onClick={() => {
              update.mutate({ user_card_id: advice.better_card.id });
            }}
          >
            Switch to {advice.better_card.nickname ?? advice.better_card.name}
          </Button>
        </div>
      ) : null}
      {editing ? (
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const cents = parseDollarsToCents(amount);
            if (cents == null || cents <= 0) return;
            update.mutate({ amount_cents: cents, user_card_id: cardId || null });
          }}
        >
          <Field
            name="amount"
            label="Amount ($)"
            inputMode="decimal"
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value);
            }}
          />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`bill-${bill.id}-card`}>Charged to</Label>
            <select
              id={`bill-${bill.id}-card`}
              className={SELECT_CLASS}
              value={cardId}
              onChange={(e) => {
                setCardId(e.target.value);
              }}
            >
              <option value="">Unknown card</option>
              {cards.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nickname ? `${c.nickname} · ${c.card.name}` : c.card.name}
                </option>
              ))}
            </select>
          </div>
          <Button type="submit" size="sm" disabled={update.isPending}>
            Save
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setEditing(false);
            }}
          >
            Cancel
          </Button>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setEditing(true);
            }}
          >
            Edit
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={update.isPending}
            onClick={() => {
              update.mutate({ active: !bill.active });
            }}
          >
            {bill.active ? "Pause" : "Resume"}
          </Button>
          {confirm ? (
            <Button
              size="sm"
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => {
                remove.mutate();
              }}
            >
              Stop and remove
            </Button>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setConfirm(true);
              }}
            >
              Remove…
            </Button>
          )}
        </div>
      )}
      {update.isError || remove.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(update.error ?? remove.error)}
        </p>
      ) : null}
    </li>
  );
}

export function RecurringPanel() {
  const query = useQuery({
    queryKey: RECURRING_KEY,
    queryFn: () => unwrap(api.GET("/api/v1/recurring")),
  });
  return (
    <div className="flex flex-col gap-6">
      <AddBill />
      {query.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : query.isError ? (
        <p className="text-sm text-destructive">{errorMessage(query.error)}</p>
      ) : query.data.bills.length === 0 ? (
        <p className="text-sm text-muted-foreground">No recurring bills yet.</p>
      ) : (
        <section aria-labelledby="bills" className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between">
            <h2 id="bills" className="text-lg font-semibold">
              Your bills ({query.data.bills.length})
            </h2>
            <p className="text-sm text-muted-foreground">
              About {formatUsd(query.data.monthly_total_cents)} a month
            </p>
          </div>
          <ul className="flex flex-col gap-3">
            {query.data.bills.map((b) => (
              <BillItem key={b.id} bill={b} />
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">
            Better-card suggestions compare your open cards using default point values. Not
            financial advice.
          </p>
        </section>
      )}
    </div>
  );
}
