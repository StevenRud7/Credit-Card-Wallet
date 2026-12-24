"use client";

import { unwrap, type components } from "@rp/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, CreditCard, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState, type SyntheticEvent } from "react";

import { Field } from "@/components/auth-forms";
import { BonusTrackerView, CardCreditsView, FeeCheckView } from "@/components/card-trackers";
import { CardTermsEditor, termsKey } from "@/components/card-terms-editor";
import { GenericCard } from "@/components/generic-card";
import { LastVerifiedBadge } from "@/components/last-verified-badge";
import { MemberPicker, useHouseholdMembers } from "@/components/member-picker";
import { SELECT_CLASS, TX_KEY } from "@/components/spending-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/ui/page-header";
import { Section, SectionStack } from "@/components/ui/section";
import { ErrorBlock, LoadingBlock } from "@/components/ui/status-blocks";
import { UrlTabs, UrlTabsContent, UrlTabsList, UrlTabsTrigger } from "@/components/ui/url-tabs";
import {
  NO_NUMBERS_HINT,
  optionalText,
  STATUS_LABEL,
  useWallet,
  WALLET_KEY,
} from "@/components/wallet-panel";
import { api } from "@/lib/api";
import { errorMessage, formText } from "@/lib/auth";
import { earnLines, HUB_TAB_LABEL, hubTabs } from "@rp/shared/card-hub";
import { feeText } from "@rp/shared/card-format";
import { formatDate, todayIso } from "@rp/shared/format";
import { HOUSEHOLD_KEY, PLANNER_KEY } from "@rp/shared/planner";
import { useHydrated } from "@/lib/use-hydrated";

type WalletCard = components["schemas"]["WalletCard"];
type Status = WalletCard["status"];

const CHANGE_LABEL = {
  monthly: "once a month",
  quarterly: "once a quarter",
  anytime: "any time",
  annually: "once a year",
  automatic: "automatically",
} as const;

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
      // Open and close dates change which card was best for past spending.
      await queryClient.invalidateQueries({ queryKey: TX_KEY });
      onDone();
    },
  });
  const onSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    save.mutate({
      opened_on: formText(form, "opened_on"),
      status,
      closed_on: status === "open" ? null : optionalText(form, "closed_on"),
      nickname: optionalText(form, "nickname"),
      notes: optionalText(form, "notes"),
      member_id: memberId,
    });
  };
  const id = `edit-${item.id}`;
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" aria-label="Edit card details">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          name="opened_on"
          label="Opened on"
          type="date"
          defaultValue={item.opened_on}
          max={todayIso()}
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
            max={todayIso()}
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
      </div>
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
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? "Saving…" : "Save"}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** Cards with Apple Pay-only rates (Apple Card): whether the holder pays with Apple Pay. */
function ApplePayControl({ item }: { item: WalletCard }) {
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: (on: boolean) =>
      unwrap(
        api.PATCH("/api/v1/wallet/cards/{user_card_id}", {
          params: { path: { user_card_id: item.id } },
          body: { pays_with_apple_pay: on },
        }),
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: WALLET_KEY });
      // Past purchases are re-scored at the rate that applies.
      await queryClient.invalidateQueries({ queryKey: TX_KEY });
    },
  });
  if (item.status !== "open" || !item.apple_pay_rules) return null;
  return (
    <Section
      title="Apple Pay"
      description="Some of this card's rates only apply when you pay with Apple Pay."
      card
    >
      <label className="flex min-h-11 items-start gap-3 rounded-lg p-2 text-sm hover:bg-muted/60">
        <input
          type="checkbox"
          className="mt-1 size-4 accent-primary"
          checked={item.pays_with_apple_pay}
          disabled={save.isPending}
          onChange={(e) => {
            save.mutate(e.target.checked);
          }}
        />
        <span className="flex flex-col gap-0.5">
          <span className="font-medium">I pay with Apple Pay on this card</span>
          <span className="text-muted-foreground">
            {item.pays_with_apple_pay
              ? "We count the Apple Pay rates, except on bills like utilities, insurance and rent, where Apple Pay usually isn't possible. Untick this if you mostly use the physical card or the card number."
              : "We count the rates for the physical card or the card number (no Apple Pay rates)."}
          </span>
        </span>
      </label>
      {save.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(save.error)}
        </p>
      ) : null}
    </Section>
  );
}

/** Rotating-category activation toggles and the choose-your-category pick. */
function CardStateControls({ item }: { item: WalletCard }) {
  const queryClient = useQueryClient();
  const done = async () => {
    await queryClient.invalidateQueries({ queryKey: WALLET_KEY });
    await queryClient.invalidateQueries({ queryKey: TX_KEY });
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
  const needsActivation = item.rotating.some((q) => q.current && !q.activated);
  return (
    <Section
      title={item.choice ? "Your bonus category" : "Rotating categories"}
      description={
        item.choice
          ? "This card earns its bonus in a category you pick with the issuer."
          : needsActivation
            ? "Activate each quarter with the issuer, then tick it here so we count the bonus."
            : "Activate each quarter with the issuer, then tick it here."
      }
      card
    >
      <div className="flex flex-col gap-3 text-sm">
        {item.rotating.map((q) => (
          <label
            key={`${q.year}-${q.quarter}`}
            className="flex min-h-11 items-start gap-3 rounded-lg p-2 hover:bg-muted/60"
          >
            <input
              type="checkbox"
              className="mt-1 size-4 accent-primary"
              checked={q.activated}
              disabled={activate.isPending}
              onChange={(e) => {
                activate.mutate({ year: q.year, quarter: q.quarter, on: e.target.checked });
              }}
            />
            <span className="flex flex-col gap-0.5">
              <span className="font-medium">
                {q.current ? "This quarter" : "Next quarter"} (Q{q.quarter} {q.year}
                {q.yours ? ", your terms" : ""}):{" "}
                {q.categories.join(", ") || "categories not announced yet"}
              </span>
              <span className="text-muted-foreground">
                {q.activated ? "Activated with the issuer." : "I activated this with the issuer."}
                {q.activation_deadline ? ` Deadline ${formatDate(q.activation_deadline)}.` : ""}
              </span>
            </span>
            {q.current && !q.activated && q.categories.length > 0 ? (
              <Badge variant="destructive" className="ml-auto shrink-0">
                Activate now
              </Badge>
            ) : null}
          </label>
        ))}
        {item.choice?.change_frequency === "automatic" ? (
          <p>
            <span className="font-medium">Automatic:</span> your top eligible category each billing
            cycle ({item.choice.options.map((o) => o.name).join(", ")}).{" "}
            <span className="text-muted-foreground">
              We work it out from the spending you log on this card each month.
            </span>
          </p>
        ) : item.choice ? (
          <div className="flex max-w-sm flex-col gap-1.5">
            <Label htmlFor={`choice-${item.id}`}>Your choice category</Label>
            <select
              id={`choice-${item.id}`}
              className={`${SELECT_CLASS} pointer-coarse:h-11`}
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
    </Section>
  );
}

function EarnRules({ item }: { item: WalletCard }) {
  const terms = useQuery({
    queryKey: termsKey(item.id),
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/wallet/cards/{user_card_id}/terms", {
          params: { path: { user_card_id: item.id } },
        }),
      ),
  });
  const lines = terms.data
    ? earnLines(terms.data, item.card.program.kind, todayIso(), item.pays_with_apple_pay)
    : [];
  return (
    <Section
      title="What it earns"
      description={`Rewards in ${item.card.program.name}${item.card.program.kind === "cash" ? "" : `, worth about ${item.card.program.default_cpp}¢ a point by default`}.`}
      actions={
        <Button asChild variant="ghost" size="sm">
          <Link href={`/wallet/${item.id}?tab=terms`}>
            <Pencil aria-hidden /> Change these
          </Link>
        </Button>
      }
      card
    >
      {terms.isError ? (
        <ErrorBlock onRetry={() => void terms.refetch()} retrying={terms.isFetching}>
          {errorMessage(terms.error)}
        </ErrorBlock>
      ) : !terms.data ? (
        <LoadingBlock rows={3} label="Loading what this card earns" />
      ) : lines.length === 0 ? (
        <p className="text-sm text-muted-foreground">No earning rules on record for this card.</p>
      ) : (
        <ul className="flex flex-col divide-y">
          {lines.map((l) => (
            <li key={l.key} className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0">
              <span className="min-w-12 rounded-md bg-primary-soft px-2 py-0.5 text-center text-sm font-semibold text-primary tabular-nums">
                {l.rate}
              </span>
              <span className="flex min-w-0 flex-1 flex-col text-sm">
                <span className="font-medium">
                  {l.what}
                  {l.applePay ? (
                    <Badge variant="secondary" className="ml-2 align-middle">
                      Apple Pay
                    </Badge>
                  ) : null}
                  {l.yours ? (
                    <Badge variant="outline" className="ml-2 align-middle">
                      Yours
                    </Badge>
                  ) : null}
                </span>
                {l.detail ? <span className="text-muted-foreground">{l.detail}</span> : null}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function Details({ item }: { item: WalletCard }) {
  const [editing, setEditing] = useState(false);
  const household = (useHouseholdMembers().data?.members.length ?? 0) > 1;
  return (
    <Section
      title="Details"
      actions={
        editing ? null : (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setEditing(true);
            }}
          >
            <Pencil aria-hidden /> Edit
          </Button>
        )
      }
      card
    >
      {editing ? (
        <EditCard
          item={item}
          onDone={() => {
            setEditing(false);
          }}
        />
      ) : (
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
          <dt className="text-muted-foreground">Status</dt>
          <dd>{STATUS_LABEL[item.status]}</dd>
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
          <dt className="text-muted-foreground">Nickname</dt>
          <dd>{item.nickname ?? <span className="text-muted-foreground">None</span>}</dd>
          {household ? (
            <>
              <dt className="text-muted-foreground">Held by</dt>
              <dd>{item.member.name}</dd>
            </>
          ) : null}
          <dt className="text-muted-foreground">Notes</dt>
          <dd className="whitespace-pre-line">
            {item.notes ?? <span className="text-muted-foreground">None</span>}
          </dd>
        </dl>
      )}
    </Section>
  );
}

function RemoveCard({ item }: { item: WalletCard }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const remove = useMutation({
    mutationFn: () =>
      unwrap(
        api.DELETE("/api/v1/wallet/cards/{user_card_id}", {
          params: { path: { user_card_id: item.id } },
        }),
      ),
    onSuccess: async () => {
      router.push("/wallet");
      await queryClient.invalidateQueries({ queryKey: WALLET_KEY });
      await queryClient.invalidateQueries({ queryKey: TX_KEY });
    },
  });
  return (
    <Section
      title="Close or remove"
      description={
        item.status === "open"
          ? "Closed this card? Edit the details and set the status to Closed: its history stays. Remove it only if you added it by mistake."
          : "Remove it only if you added it by mistake: closed cards keep your past spending scored correctly."
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        {confirm ? (
          <>
            <Button
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => {
                remove.mutate();
              }}
            >
              <Trash2 aria-hidden /> Remove for good
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setConfirm(false);
              }}
            >
              Keep it
            </Button>
          </>
        ) : (
          <Button
            variant="outline"
            onClick={() => {
              setConfirm(true);
            }}
          >
            <Trash2 aria-hidden /> Remove card…
          </Button>
        )}
      </div>
      {remove.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(remove.error)}
        </p>
      ) : null}
    </Section>
  );
}

function Summary({ item }: { item: WalletCard }) {
  return (
    <div className="flex flex-col gap-5 rounded-xl bg-card p-5 shadow-xs ring-1 ring-foreground/8 sm:flex-row sm:items-center">
      <div className="w-full max-w-72 shrink-0 self-center">
        <GenericCard
          name={item.card.name}
          issuer={item.card.issuer}
          network={item.card.network}
          color={item.card.color}
          nickname={item.nickname ?? undefined}
          annualFeeCents={item.card.annual_fee_cents}
        />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm">
          <dt className="text-muted-foreground">Issuer</dt>
          <dd>{item.card.issuer}</dd>
          <dt className="text-muted-foreground">Earns</dt>
          <dd>{item.card.program.name}</dd>
          <dt className="text-muted-foreground">Annual fee</dt>
          <dd className="tabular-nums">{feeText(item.card.annual_fee_cents)}</dd>
          <dt className="text-muted-foreground">Opened</dt>
          <dd>{formatDate(item.opened_on)}</dd>
        </dl>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant={item.status === "open" ? "secondary" : "outline"}>
            {STATUS_LABEL[item.status]}
          </Badge>
          {item.customized ? <Badge variant="outline">Your edits</Badge> : null}
          <LastVerifiedBadge date={item.card.last_verified_on} />
        </div>
        <Link
          href={`/cards/${item.card.slug}`}
          className="inline-flex w-fit items-center gap-1 text-sm text-primary underline-offset-4 hover:underline"
        >
          Full card details <ArrowRight aria-hidden className="size-3.5" />
        </Link>
      </div>
    </div>
  );
}

export function CardHub() {
  const { id } = useParams<{ id: string }>();
  const hydrated = useHydrated();
  const wallet = useWallet();
  const back = (
    <Link
      href="/wallet"
      className="inline-flex items-center gap-1 underline-offset-4 hover:text-foreground hover:underline"
    >
      <ArrowLeft aria-hidden className="size-4" /> My cards
    </Link>
  );
  if (!hydrated || wallet.isPending) {
    return (
      <>
        <PageHeader eyebrow={back} title="Your card" />
        <LoadingBlock variant="panel" label="Loading your card" />
      </>
    );
  }
  if (wallet.isError) {
    return (
      <>
        <PageHeader eyebrow={back} title="Your card" />
        <ErrorBlock onRetry={() => void wallet.refetch()} retrying={wallet.isFetching}>
          {errorMessage(wallet.error)}
        </ErrorBlock>
      </>
    );
  }
  const item = wallet.data.cards.find((c) => c.id === id);
  if (!item) {
    return (
      <>
        <PageHeader eyebrow={back} title="Card not found" />
        <EmptyState
          icon={CreditCard}
          title="We couldn't find that card"
          action={
            <Button asChild>
              <Link href="/wallet">Back to my cards</Link>
            </Button>
          }
        >
          It may have been removed, or it belongs to a different account.
        </EmptyState>
      </>
    );
  }
  const tabs = hubTabs(item.status);
  return (
    <>
      <PageHeader
        eyebrow={back}
        title={item.nickname ?? item.card.name}
        description={
          item.nickname
            ? `${item.card.name}. What it earns, whether it pays for its fee, and its credits and bonus.`
            : "What it earns, whether it pays for its fee, and its credits and bonus."
        }
      />
      <SectionStack>
        <Summary item={item} />
        <UrlTabs values={tabs} defaultValue="overview" className="gap-6">
          <UrlTabsList aria-label="Card sections" className="tabs-scroll max-w-full justify-start">
            {tabs.map((t) => (
              <UrlTabsTrigger key={t} value={t} className="flex-none">
                {HUB_TAB_LABEL[t]}
              </UrlTabsTrigger>
            ))}
          </UrlTabsList>
          <UrlTabsContent value="overview">
            <SectionStack>
              <CardStateControls item={item} />
              <ApplePayControl item={item} />
              <EarnRules item={item} />
              <Details item={item} />
              <RemoveCard item={item} />
            </SectionStack>
          </UrlTabsContent>
          {tabs.includes("fee-check") ? (
            <UrlTabsContent value="fee-check">
              <FeeCheckView id={item.id} />
            </UrlTabsContent>
          ) : null}
          <UrlTabsContent value="credits">
            <div className="flex flex-col gap-4">
              <p className="text-muted-foreground">
                Mark what you used each period. Credits left unused when a period ends count as
                missed value on your Overview.
              </p>
              <CardCreditsView id={item.id} />
            </div>
          </UrlTabsContent>
          <UrlTabsContent value="bonus">
            <BonusTrackerView id={item.id} />
          </UrlTabsContent>
          <UrlTabsContent value="terms">
            <CardTermsEditor id={item.id} />
          </UrlTabsContent>
        </UrlTabs>
      </SectionStack>
    </>
  );
}
