"use client";

import { unwrap, type components } from "@rp/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState, type SyntheticEvent } from "react";

import { Field } from "@/components/auth-forms";
import { GenericCard } from "@/components/generic-card";
import { LastVerifiedBadge } from "@/components/last-verified-badge";
import { MemberPicker, useHouseholdMembers } from "@/components/member-picker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { errorMessage, formText } from "@/lib/auth";
import { feeText } from "@/lib/card-format";
import { formatDate } from "@/lib/format";
import { HOUSEHOLD_KEY, PLANNER_KEY } from "@/lib/planner";

type WalletCard = components["schemas"]["WalletCard"];
type Status = WalletCard["status"];

export const WALLET_KEY = ["wallet", "cards"] as const;

const STATUS_LABEL: Record<Status, string> = {
  open: "Open",
  closed: "Closed",
  product_changed: "Product changed",
};

const SELECT_CLASS =
  "h-9 w-full rounded-lg border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30";

const NO_NUMBERS_HINT = "No card or account numbers: they're never needed and are rejected.";

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Empty optional text -> null (clears the field). */
function optional(form: FormData, name: string): string | null {
  const value = formText(form, name).trim();
  return value === "" ? null : value;
}

function AddCard({ ownedCount }: { ownedCount: number }) {
  const preselect = useSearchParams().get("add") ?? "";
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState("");
  const [slug, setSlug] = useState(preselect);
  const [open, setOpen] = useState(Boolean(preselect) || ownedCount === 0);
  const [memberId, setMemberId] = useState("");
  const catalog = useQuery({
    queryKey: ["catalog", "cards", {}],
    queryFn: () => unwrap(api.GET("/api/v1/catalog/cards")),
  });
  const matches = useMemo(() => {
    const text = filter.trim().toLowerCase();
    return (catalog.data?.cards ?? []).filter(
      (c) => !text || `${c.name} ${c.issuer}`.toLowerCase().includes(text),
    );
  }, [catalog.data, filter]);

  const add = useMutation({
    mutationFn: (body: components["schemas"]["WalletCardCreate"]) =>
      unwrap(api.POST("/api/v1/wallet/cards", { body })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: WALLET_KEY });
      setSlug("");
      setOpen(false);
    },
  });
  const onSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    add.mutate({
      card_slug: formText(form, "card_slug"),
      opened_on: formText(form, "opened_on"),
      status: "open",
      counts_toward_524: true,
      member_id: memberId || null,
      nickname: optional(form, "nickname"),
      notes: optional(form, "notes"),
    });
  };

  if (!open) {
    return (
      <div>
        <Button
          onClick={() => {
            setOpen(true);
          }}
        >
          Add a card
        </Button>
      </div>
    );
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 className="text-base font-semibold">Add a card you hold</h2>
        </CardTitle>
        <CardDescription>
          Pick the product from the catalog. Only verified cards are listed.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="wallet-filter">Find a card</Label>
            <Input
              id="wallet-filter"
              type="search"
              placeholder="Name or issuer"
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
              }}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="wallet-card">Card</Label>
            <select
              id="wallet-card"
              name="card_slug"
              required
              className={SELECT_CLASS}
              value={slug}
              onChange={(e) => {
                setSlug(e.target.value);
              }}
            >
              <option value="" disabled>
                {catalog.isPending ? "Loading…" : `Choose (${matches.length} shown)`}
              </option>
              {matches.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.name} · {c.issuer}
                </option>
              ))}
            </select>
          </div>
          <Field name="opened_on" label="Opened on" type="date" required max={today()} />
          <MemberPicker
            id="wallet-member"
            label="Held by"
            value={memberId}
            onChange={setMemberId}
          />
          <Field
            name="nickname"
            label="Nickname (optional)"
            maxLength={100}
            hint={NO_NUMBERS_HINT}
          />
          <Field name="notes" label="Notes (optional)" maxLength={2000} />
          {add.isError ? (
            <p role="alert" className="text-sm text-destructive">
              {errorMessage(add.error)}
            </p>
          ) : null}
          <div className="flex gap-2">
            <Button type="submit" disabled={add.isPending || !slug}>
              {add.isPending ? "Adding…" : "Add to wallet"}
            </Button>
            {ownedCount > 0 ? (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setOpen(false);
                }}
              >
                Cancel
              </Button>
            ) : null}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function EditCard({ item, onDone }: { item: WalletCard; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<Status>(item.status);
  const [memberId, setMemberId] = useState(item.member.id);
  const save = useMutation({
    mutationFn: (body: components["schemas"]["WalletCardUpdate"]) =>
      unwrap(
        api.PATCH("/api/v1/wallet/cards/{user_card_id}", {
          params: { path: { user_card_id: item.id } },
          body,
        }),
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: WALLET_KEY });
      await queryClient.invalidateQueries({ queryKey: HOUSEHOLD_KEY });
      await queryClient.invalidateQueries({ queryKey: PLANNER_KEY });
      onDone();
    },
  });
  const onSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    save.mutate({
      opened_on: formText(form, "opened_on"),
      status,
      closed_on: status === "open" ? null : optional(form, "closed_on"),
      nickname: optional(form, "nickname"),
      notes: optional(form, "notes"),
      member_id: memberId,
    });
  };
  const id = `edit-${item.id}`;
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3 rounded-lg border p-3">
      <Field
        name="opened_on"
        label="Opened on"
        type="date"
        defaultValue={item.opened_on}
        max={today()}
        required
      />
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-status`}>Status</Label>
        <select
          id={`${id}-status`}
          className={SELECT_CLASS}
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as Status);
          }}
        >
          <option value="open">Open</option>
          <option value="closed">Closed</option>
          <option value="product_changed">Product changed</option>
        </select>
      </div>
      {status !== "open" ? (
        <Field
          name="closed_on"
          label={status === "closed" ? "Closed on" : "Changed on"}
          type="date"
          defaultValue={item.closed_on ?? ""}
          max={today()}
          required
        />
      ) : null}
      <Field
        name="nickname"
        label="Nickname"
        defaultValue={item.nickname ?? ""}
        maxLength={100}
        hint={NO_NUMBERS_HINT}
      />
      <Field name="notes" label="Notes" defaultValue={item.notes ?? ""} maxLength={2000} />
      <MemberPicker
        id={`${id}-member`}
        label="Held by (its spending moves too)"
        value={memberId}
        onChange={setMemberId}
      />
      {save.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(save.error)}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={save.isPending}>
          Save
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

const CHANGE_LABEL = {
  monthly: "once a month",
  quarterly: "once a quarter",
  anytime: "any time",
  annually: "once a year",
  automatic: "automatically",
} as const;

/** Rotating-category activation toggles and the choose-your-category pick. */
function CardStateControls({ item }: { item: WalletCard }) {
  const queryClient = useQueryClient();
  const done = async () => {
    await queryClient.invalidateQueries({ queryKey: WALLET_KEY });
  };
  const activate = useMutation({
    mutationFn: ({ year, quarter, on }: { year: number; quarter: number; on: boolean }) => {
      const params = { params: { path: { user_card_id: item.id, year, quarter } } };
      return on
        ? unwrap(
            api.PUT("/api/v1/wallet/cards/{user_card_id}/activations/{year}/{quarter}", params),
          )
        : unwrap(
            api.DELETE("/api/v1/wallet/cards/{user_card_id}/activations/{year}/{quarter}", params),
          );
    },
    onSuccess: done,
  });
  const choose = useMutation({
    mutationFn: (slug: string) =>
      unwrap(
        api.PUT("/api/v1/wallet/cards/{user_card_id}/choice", {
          params: { path: { user_card_id: item.id } },
          body: { category_slug: slug },
        }),
      ),
    onSuccess: done,
  });
  if (item.status !== "open" || (item.rotating.length === 0 && !item.choice)) return null;
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-muted/50 p-3 text-sm">
      {item.rotating.map((q) => (
        <label key={`${q.year}-${q.quarter}`} className="flex items-start gap-2">
          <input
            type="checkbox"
            className="mt-1"
            checked={q.activated}
            disabled={activate.isPending}
            onChange={(e) => {
              activate.mutate({ year: q.year, quarter: q.quarter, on: e.target.checked });
            }}
          />
          <span>
            <span className="font-medium">
              {q.current ? "This quarter" : "Next"} (Q{q.quarter} {q.year}
              {q.yours ? ", your terms" : ""}):
            </span>{" "}
            {q.categories.join(", ") || "categories not announced"}.{" "}
            <span className="text-muted-foreground">
              I activated this with the issuer
              {q.activation_deadline ? ` (deadline ${formatDate(q.activation_deadline)})` : ""}.
            </span>
          </span>
        </label>
      ))}
      {item.choice?.change_frequency === "automatic" ? (
        <p>
          <span className="font-medium">Bonus category:</span> automatic, your top eligible category
          each billing cycle ({item.choice.options.map((o) => o.name).join(", ")}).{" "}
          <span className="text-muted-foreground">
            We work it out from the spending you log on this card each month.
          </span>
        </p>
      ) : item.choice ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`choice-${item.id}`}>Your choice category</Label>
          <select
            id={`choice-${item.id}`}
            className={SELECT_CLASS}
            value={item.choice.selected?.slug ?? ""}
            disabled={choose.isPending}
            onChange={(e) => {
              if (e.target.value) choose.mutate(e.target.value);
            }}
          >
            <option value="" disabled>
              Pick the one you chose with the issuer
            </option>
            {item.choice.options.map((o) => (
              <option key={o.slug} value={o.slug}>
                {o.name}
              </option>
            ))}
          </select>
          <span className="text-xs text-muted-foreground">
            The issuer lets you change it {CHANGE_LABEL[item.choice.change_frequency]}. A change
            here applies from today.
          </span>
        </div>
      ) : null}
      {activate.isError || choose.isError ? (
        <p role="alert" className="text-destructive">
          {errorMessage(activate.error ?? choose.error)}
        </p>
      ) : null}
    </div>
  );
}

function WalletItem({ item }: { item: WalletCard }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const household = (useHouseholdMembers().data?.members.length ?? 0) > 1;
  const remove = useMutation({
    mutationFn: () =>
      unwrap(
        api.DELETE("/api/v1/wallet/cards/{user_card_id}", {
          params: { path: { user_card_id: item.id } },
        }),
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: WALLET_KEY });
    },
  });
  const closed = item.status !== "open";
  return (
    <li className={`flex flex-col gap-3 rounded-xl border p-4 ${closed ? "opacity-75" : ""}`}>
      <GenericCard
        name={item.card.name}
        issuer={item.card.issuer}
        network={item.card.network}
        color={item.card.color}
        nickname={item.nickname ?? undefined}
        annualFeeCents={item.card.annual_fee_cents}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={closed ? "outline" : "secondary"}>{STATUS_LABEL[item.status]}</Badge>
        <LastVerifiedBadge date={item.card.last_verified_on} />
        {item.customized ? <Badge variant="outline">Your edits</Badge> : null}
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        {household ? (
          <>
            <dt className="text-muted-foreground">Held by</dt>
            <dd>{item.member.name}</dd>
          </>
        ) : null}
        <dt className="text-muted-foreground">Opened</dt>
        <dd>{formatDate(item.opened_on)}</dd>
        {item.closed_on ? (
          <>
            <dt className="text-muted-foreground">
              {item.status === "closed" ? "Closed" : "Changed"}
            </dt>
            <dd>{formatDate(item.closed_on)}</dd>
          </>
        ) : null}
        <dt className="text-muted-foreground">Annual fee</dt>
        <dd>{feeText(item.card.annual_fee_cents)}</dd>
        <dt className="text-muted-foreground">Earns</dt>
        <dd>{item.card.program.name}</dd>
        {item.notes ? (
          <>
            <dt className="text-muted-foreground">Notes</dt>
            <dd className="whitespace-pre-line">{item.notes}</dd>
          </>
        ) : null}
      </dl>
      <CardStateControls item={item} />
      {editing ? (
        <EditCard
          item={item}
          onDone={() => {
            setEditing(false);
          }}
        />
      ) : (
        <div className="mt-auto flex flex-wrap items-center gap-2 text-sm">
          <Link href={`/cards/${item.card.slug}`} className="underline">
            Card details
          </Link>
          <Link href={`/wallet/${item.id}/terms`} className="underline">
            Edit card terms
          </Link>
          {closed ? null : (
            <Link href={`/wallet/${item.id}/fee-check`} className="underline">
              Fee check
            </Link>
          )}
          <Link href={`/wallet/${item.id}/credits`} className="underline">
            Credits
          </Link>
          <Link href={`/wallet/${item.id}/bonus`} className="underline">
            Sign-up bonus
          </Link>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setEditing(true);
            }}
          >
            Edit
          </Button>
          {confirmRemove ? (
            <>
              <Button
                size="sm"
                variant="destructive"
                disabled={remove.isPending}
                onClick={() => {
                  remove.mutate();
                }}
              >
                Remove for good
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setConfirmRemove(false);
                }}
              >
                Keep
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setConfirmRemove(true);
              }}
            >
              Remove
            </Button>
          )}
        </div>
      )}
      {remove.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(remove.error)}
        </p>
      ) : null}
    </li>
  );
}

export function WalletPanel() {
  const wallet = useQuery({
    queryKey: WALLET_KEY,
    queryFn: () => unwrap(api.GET("/api/v1/wallet/cards")),
  });
  if (wallet.isPending) return <Skeleton className="h-64 w-full" />;
  if (wallet.isError) {
    return (
      <p className="text-sm">
        {errorMessage(wallet.error)}{" "}
        <Link href="/login" className="underline">
          Sign in
        </Link>
      </p>
    );
  }
  const cards = wallet.data.cards;
  const open = cards.filter((c) => c.status === "open");
  const past = cards.filter((c) => c.status !== "open");
  return (
    <div className="flex flex-col gap-6">
      <AddCard ownedCount={cards.length} />
      {cards.length > 0 ? (
        <nav aria-label="Plan with your wallet" className="flex flex-wrap gap-4 text-sm">
          <Link href="/what-if" className="underline">
            What-if simulator
          </Link>
          <Link href="/ecosystem" className="underline">
            Your points ecosystem
          </Link>
          <Link href="/fit" className="underline">
            How would a new card fit?
          </Link>
        </nav>
      ) : null}
      {cards.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Your wallet is empty. Add the cards you hold to see which one to use and what you&apos;re
          missing.
        </p>
      ) : null}
      {open.length > 0 ? (
        <section aria-labelledby="open-cards" className="flex flex-col gap-3">
          <h2 id="open-cards" className="text-lg font-semibold">
            Open cards ({open.length})
          </h2>
          <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {open.map((c) => (
              <WalletItem key={c.id} item={c} />
            ))}
          </ul>
        </section>
      ) : null}
      {past.length > 0 ? (
        <section aria-labelledby="past-cards" className="flex flex-col gap-3">
          <h2 id="past-cards" className="text-lg font-semibold">
            Closed or changed ({past.length})
          </h2>
          <p className="text-sm text-muted-foreground">
            Kept for history: past spending is scored with the cards you had then.
          </p>
          <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {past.map((c) => (
              <WalletItem key={c.id} item={c} />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
