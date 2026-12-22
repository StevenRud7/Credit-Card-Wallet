"use client";

import { unwrap, type components } from "@rp/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { ChevronRight, CreditCard, Plus, RotateCw, Search } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useRef, useState, type SyntheticEvent } from "react";

import { CreditsOverview } from "@/components/card-trackers";
import { Field } from "@/components/auth-forms";
import { GenericCard } from "@/components/generic-card";
import { LastVerifiedBadge } from "@/components/last-verified-badge";
import { MemberPicker, useHouseholdMembers } from "@/components/member-picker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/ui/page-header";
import { Section, SectionStack } from "@/components/ui/section";
import { ErrorBlock, LoadingBlock } from "@/components/ui/status-blocks";
import { UrlTabs, UrlTabsContent, UrlTabsList, UrlTabsTrigger } from "@/components/ui/url-tabs";
import { api } from "@/lib/api";
import { errorMessage, formText } from "@/lib/auth";
import { activationNeeded, splitByStatus } from "@rp/shared/card-hub";
import { feeText } from "@rp/shared/card-format";
import { formatDate, todayIso } from "@rp/shared/format";
import { useHydrated } from "@/lib/use-hydrated";

type WalletCard = components["schemas"]["WalletCard"];
type Status = WalletCard["status"];

export const WALLET_KEY = ["wallet", "cards"] as const;

export const STATUS_LABEL: Record<Status, string> = {
  open: "Open",
  closed: "Closed",
  product_changed: "Product changed",
};

export const NO_NUMBERS_HINT = "No card or account numbers: they're never needed and are rejected.";

/** How many catalog matches the add dialog lists at once. */
const MAX_MATCHES = 40;

export function useWallet() {
  return useQuery({
    queryKey: WALLET_KEY,
    queryFn: () => unwrap(api.GET("/api/v1/wallet/cards")),
  });
}

/** Empty optional text -> null (clears the field). */
export function optionalText(form: FormData, name: string): string | null {
  const value = formText(form, name).trim();
  return value === "" ? null : value;
}

export function AddCardDialog({
  open,
  onOpenChange,
  preselect,
  ownedSlugs,
  onAdded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  preselect: string;
  ownedSlugs: Set<string>;
  onAdded: (card: WalletCard) => void;
}) {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState("");
  const [slug, setSlug] = useState(preselect);
  const [memberId, setMemberId] = useState("");
  const detailsRef = useRef<HTMLDivElement>(null);
  const catalog = useQuery({
    queryKey: ["catalog", "cards", {}],
    queryFn: () => unwrap(api.GET("/api/v1/catalog/cards")),
    enabled: open,
  });
  const all = useMemo(() => catalog.data?.cards ?? [], [catalog.data]);
  const matches = useMemo(() => {
    const words = filter.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return all.filter((c) => {
      const text = `${c.name} ${c.issuer} ${c.program.name}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [all, filter]);
  const chosen = all.find((c) => c.slug === slug);
  // Keep the chosen card on screen even when the search no longer matches it.
  const shown = matches.slice(0, MAX_MATCHES);
  if (chosen && !shown.some((c) => c.slug === chosen.slug)) shown.unshift(chosen);

  const add = useMutation({
    mutationFn: (body: components["schemas"]["WalletCardCreate"]) =>
      unwrap(api.POST("/api/v1/wallet/cards", { body })),
    onSuccess: async (card) => {
      await queryClient.invalidateQueries({ queryKey: WALLET_KEY });
      await queryClient.invalidateQueries({ queryKey: ["transactions"] });
      setSlug("");
      setFilter("");
      onAdded(card);
    },
  });
  const onSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!slug) return;
    const form = new FormData(event.currentTarget);
    add.mutate({
      card_slug: slug,
      opened_on: formText(form, "opened_on"),
      status: "open",
      counts_toward_524: true,
      pays_with_apple_pay: true,
      member_id: memberId || null,
      nickname: optionalText(form, "nickname"),
      notes: null,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] grid-cols-1 overflow-y-auto sm:max-w-lg [&>*]:min-w-0">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">Add a card</DialogTitle>
          <DialogDescription>
            Pick the card from the catalog and tell us when you opened it. No card numbers.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="add-card-search">Find your card</Label>
            <div className="relative">
              <Search
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                id="add-card-search"
                type="search"
                autoComplete="off"
                placeholder="Card name, issuer or program"
                className="pl-8 pointer-coarse:h-11"
                value={filter}
                aria-controls="add-card-results"
                onChange={(e) => {
                  setFilter(e.target.value);
                }}
              />
            </div>
          </div>
          <fieldset className="flex min-w-0 flex-col gap-1.5">
            <legend className="sr-only">Card</legend>
            {catalog.isPending ? (
              <LoadingBlock rows={3} label="Loading the card catalog" />
            ) : catalog.isError ? (
              <ErrorBlock onRetry={() => void catalog.refetch()} retrying={catalog.isFetching}>
                {errorMessage(catalog.error)}
              </ErrorBlock>
            ) : (
              <>
                <ul
                  id="add-card-results"
                  className="flex max-h-72 flex-col gap-1 overflow-y-auto rounded-lg p-0.5"
                >
                  {shown.map((c) => (
                    <li key={c.slug}>
                      <label
                        className={cn(
                          "relative flex min-h-14 cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 ring-1 ring-transparent transition-colors hover:bg-muted has-[:checked]:bg-primary-soft has-[:checked]:ring-primary/40 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                        )}
                        onClick={(e) => {
                          // A tap or click (not arrow keys, which shouldn't jump away from
                          // the list): show the next step, the open date and nickname.
                          if (e.detail === 0) return;
                          requestAnimationFrame(() => {
                            const reduce = window.matchMedia(
                              "(prefers-reduced-motion: reduce)",
                            ).matches;
                            detailsRef.current?.scrollIntoView({
                              block: "nearest",
                              behavior: reduce ? "auto" : "smooth",
                            });
                          });
                        }}
                      >
                        <input
                          type="radio"
                          name="card_slug"
                          value={c.slug}
                          checked={slug === c.slug}
                          className="sr-only"
                          onChange={() => {
                            setSlug(c.slug);
                          }}
                        />
                        <span className="w-14 shrink-0">
                          <GenericCard
                            size="sm"
                            name={c.name}
                            issuer={c.issuer}
                            network={c.network}
                            color={c.color}
                            annualFeeCents={c.annual_fee_cents}
                          />
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate text-sm font-medium">{c.name}</span>
                          <span className="truncate text-xs text-muted-foreground">
                            {c.issuer} · {feeText(c.annual_fee_cents)} a year
                          </span>
                        </span>
                        {ownedSlugs.has(c.slug) ? (
                          <Badge variant="secondary">In your cards</Badge>
                        ) : null}
                      </label>
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-muted-foreground" aria-live="polite">
                  {matches.length === 0
                    ? "No cards match. Try the issuer's name, like Chase or Amex."
                    : matches.length > MAX_MATCHES
                      ? `Showing ${MAX_MATCHES} of ${matches.length}. Keep typing to narrow it down.`
                      : `${matches.length} card${matches.length === 1 ? "" : "s"}.`}
                </p>
              </>
            )}
          </fieldset>
          <div ref={detailsRef} className="grid scroll-mt-4 gap-4 sm:grid-cols-2">
            <Field
              name="opened_on"
              label="Opened on"
              type="date"
              required
              max={todayIso()}
              className="pointer-coarse:h-11"
            />
            <Field
              name="nickname"
              label="Nickname (optional)"
              maxLength={100}
              placeholder="e.g. Groceries card"
              className="pointer-coarse:h-11"
            />
          </div>
          <p className="-mt-2 text-xs text-muted-foreground">{NO_NUMBERS_HINT}</p>
          <MemberPicker
            id="add-card-member"
            label="Held by"
            value={memberId}
            onChange={setMemberId}
          />
          {add.isError ? (
            <p role="alert" className="text-sm text-destructive">
              {errorMessage(add.error)}
            </p>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                onOpenChange(false);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={add.isPending || !slug}>
              {add.isPending ? "Adding…" : chosen ? `Add ${chosen.name}` : "Add card"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function WalletTile({ item, household }: { item: WalletCard; household: boolean }) {
  const closed = item.status !== "open";
  const activate = activationNeeded(item);
  const title = item.nickname ?? item.card.name;
  return (
    <li>
      <Link
        href={`/wallet/${item.id}`}
        className="group flex h-full flex-col gap-4 rounded-xl bg-card p-4 text-card-foreground shadow-xs ring-1 ring-foreground/8 transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <GenericCard
          name={item.card.name}
          issuer={item.card.issuer}
          network={item.card.network}
          color={item.card.color}
          nickname={item.nickname ?? undefined}
          annualFeeCents={item.card.annual_fee_cents}
          className={cn("mx-auto", closed && "opacity-60 grayscale-[40%]")}
        />
        <div className="flex flex-col gap-1">
          <span className="flex items-start justify-between gap-2">
            <span className="font-semibold">{title}</span>
            <ChevronRight
              aria-hidden
              className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
            />
          </span>
          {item.nickname ? (
            <span className="text-sm text-muted-foreground">{item.card.name}</span>
          ) : null}
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted-foreground">Earns</dt>
          <dd>{item.card.program.name}</dd>
          <dt className="text-muted-foreground">Annual fee</dt>
          <dd className="tabular-nums">{feeText(item.card.annual_fee_cents)}</dd>
          {household ? (
            <>
              <dt className="text-muted-foreground">Held by</dt>
              <dd>{item.member.name}</dd>
            </>
          ) : null}
          {item.closed_on ? (
            <>
              <dt className="text-muted-foreground">
                {item.status === "closed" ? "Closed" : "Changed"}
              </dt>
              <dd>{formatDate(item.closed_on)}</dd>
            </>
          ) : (
            <>
              <dt className="text-muted-foreground">Opened</dt>
              <dd>{formatDate(item.opened_on)}</dd>
            </>
          )}
        </dl>
        {activate ? (
          <p className="flex items-start gap-2 rounded-lg bg-warning-soft px-3 py-2 text-sm">
            <RotateCw aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
            <span>
              <span className="font-medium">Activate now:</span> Q{activate.quarter}{" "}
              {activate.categories.join(", ")}
            </span>
          </p>
        ) : null}
        <div className="mt-auto flex flex-wrap items-center gap-1.5">
          <Badge variant={closed ? "outline" : "secondary"}>{STATUS_LABEL[item.status]}</Badge>
          {item.customized ? <Badge variant="outline">Your edits</Badge> : null}
          <LastVerifiedBadge date={item.card.last_verified_on} />
        </div>
      </Link>
    </li>
  );
}

function CardGrid({ cards }: { cards: WalletCard[] }) {
  const household = (useHouseholdMembers().data?.members.length ?? 0) > 1;
  const { open, past } = splitByStatus(cards);
  return (
    <SectionStack>
      {open.length > 0 ? (
        <Section
          title={`Open cards (${open.length})`}
          description="Open a card to see what it earns, its fee check, credits and sign-up bonus."
        >
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {open.map((c) => (
              <WalletTile key={c.id} item={c} household={household} />
            ))}
          </ul>
        </Section>
      ) : null}
      {past.length > 0 ? (
        <Section
          title={`Closed or changed (${past.length})`}
          description="Kept for history: past spending is scored with the cards you had then."
        >
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {past.map((c) => (
              <WalletTile key={c.id} item={c} household={household} />
            ))}
          </ul>
        </Section>
      ) : null}
    </SectionStack>
  );
}

export function WalletPanel() {
  const hydrated = useHydrated();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const wallet = useWallet();
  const addParam = searchParams.get("add");
  const [added, setAdded] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  // ?add=<slug> (from a card's catalog page) or ?add=1 opens the dialog.
  const open = dialogOpen || addParam !== null;

  const setOpen = (next: boolean) => {
    setDialogOpen(next);
    if (!next && addParam !== null) {
      const params = new URLSearchParams(searchParams.toString());
      params.delete("add");
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    }
  };

  const addButton = (
    <Button
      size="lg"
      onClick={() => {
        setAdded(null);
        setOpen(true);
      }}
    >
      <Plus aria-hidden /> Add a card
    </Button>
  );

  let body;
  if (!hydrated || wallet.isPending) {
    body = <LoadingBlock variant="panel" label="Loading your cards" />;
  } else if (wallet.isError) {
    body = (
      <ErrorBlock onRetry={() => void wallet.refetch()} retrying={wallet.isFetching}>
        {errorMessage(wallet.error)}{" "}
        <Link href="/login" className="underline">
          Sign in
        </Link>
      </ErrorBlock>
    );
  } else if (wallet.data.cards.length === 0) {
    body = (
      <EmptyState icon={CreditCard} title="Add your first card" action={addButton}>
        Pick the cards you carry from the catalog. We&apos;ll show what each one earns, where they
        overlap, and which one to use for what. No bank logins and no card numbers.
      </EmptyState>
    );
  } else {
    body = (
      <UrlTabs values={["cards", "credits"]} defaultValue="cards" className="gap-6">
        <UrlTabsList aria-label="My cards views">
          <UrlTabsTrigger value="cards">Cards ({wallet.data.cards.length})</UrlTabsTrigger>
          <UrlTabsTrigger value="credits">Credits</UrlTabsTrigger>
        </UrlTabsList>
        <UrlTabsContent value="cards">
          <CardGrid cards={wallet.data.cards} />
        </UrlTabsContent>
        <UrlTabsContent value="credits">
          <Section
            title="Statement credits"
            description="Credits on your open cards, soonest reset first. Open one to mark what you used."
          >
            <CreditsOverview />
          </Section>
        </UrlTabsContent>
      </UrlTabs>
    );
  }

  const cards = wallet.data?.cards ?? [];
  return (
    <>
      <PageHeader
        title="My cards"
        description="The cards you have. Add one to see what it earns, where it overlaps with the others, and what it's worth to you."
        actions={cards.length > 0 ? addButton : null}
      />
      <p role="status" aria-live="polite" className={added ? "mb-6" : "sr-only"}>
        {added ? (
          <span className="flex items-center gap-2 rounded-xl bg-success-soft px-4 py-3 text-sm ring-1 ring-foreground/5">
            Added {added}. Open it to see what it earns.
          </span>
        ) : null}
      </p>
      {body}
      {hydrated ? (
        <AddCardDialog
          key={addParam ?? "manual"}
          open={open}
          onOpenChange={setOpen}
          preselect={addParam && addParam !== "1" ? addParam : ""}
          ownedSlugs={new Set(cards.map((c) => c.card.slug))}
          onAdded={(card) => {
            setAdded(card.nickname ?? card.card.name);
            setOpen(false);
          }}
        />
      ) : null}
    </>
  );
}
