"use client";

import { unwrap, type components } from "@rp/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState, type SyntheticEvent } from "react";

import { MerchantInput, type MerchantInfo } from "@/components/merchant-input";
import { SELECT_CLASS } from "@/components/spending-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { WALLET_KEY } from "@/components/wallet-panel";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/auth";
import { CAP_PERIODS, periodLabel, rateError, ruleText, upcomingQuarters } from "@/lib/card-terms";
import { formatUsd, parseDollarsToCents, todayIso } from "@/lib/format";

type Terms = components["schemas"]["CardTermsResponse"];
type YourRuleIn = components["schemas"]["YourRuleIn"];
type YourQuarterIn = components["schemas"]["YourQuarterIn"];
type Quarter = components["schemas"]["QuarterTermsOut"];
type CapPeriod = NonNullable<YourRuleIn["cap_period"]>;

const termsKey = (id: string) => ["wallet", "terms", id] as const;

function useEdit(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (run: () => Promise<Terms>) => run(),
    onSuccess: async (data) => {
      queryClient.setQueryData(termsKey(id), data);
      await queryClient.invalidateQueries({ queryKey: WALLET_KEY });
      // Every reward number for this card may change.
      await queryClient.invalidateQueries({ queryKey: ["transactions"] });
    },
  });
}

function CatalogRules({ id, terms }: { id: string; terms: Terms }) {
  const edit = useEdit(id);
  const path = { params: { path: { user_card_id: id, earn_rule_id: "" } } };
  return (
    <Card>
      <CardHeader>
        <CardTitle>From the card data</CardTitle>
        <CardDescription>
          Verified against the issuer&apos;s site. Turn a rule off if your card doesn&apos;t have
          it.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col divide-y text-sm">
          {terms.catalog_rules.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className={r.hidden ? "text-muted-foreground line-through" : ""}>
                {ruleText(r)}
                {r.notes ? (
                  <span className="block text-xs text-muted-foreground no-underline">
                    {r.notes}
                  </span>
                ) : null}
              </span>
              <Button
                size="sm"
                variant={r.hidden ? "default" : "outline"}
                disabled={edit.isPending}
                onClick={() => {
                  const params = {
                    params: { path: { ...path.params.path, earn_rule_id: r.id } },
                  };
                  edit.mutate(() =>
                    r.hidden
                      ? unwrap(
                          api.DELETE(
                            "/api/v1/wallet/cards/{user_card_id}/terms/hidden/{earn_rule_id}",
                            params,
                          ),
                        )
                      : unwrap(
                          api.PUT(
                            "/api/v1/wallet/cards/{user_card_id}/terms/hidden/{earn_rule_id}",
                            params,
                          ),
                        ),
                  );
                }}
              >
                {r.hidden ? "Turn back on" : "Not on my card"}
              </Button>
            </li>
          ))}
        </ul>
        {edit.isError ? (
          <p role="alert" className="mt-2 text-sm text-destructive">
            {errorMessage(edit.error)}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function AddRuleForm({ id }: { id: string }) {
  const edit = useEdit(id);
  const categories = useQuery({
    queryKey: ["catalog", "categories"],
    queryFn: () => unwrap(api.GET("/api/v1/catalog/categories")),
    staleTime: 10 * 60_000,
  });
  const [matchType, setMatchType] = useState<YourRuleIn["match_type"]>("category");
  const [category, setCategory] = useState("");
  const [merchantText, setMerchantText] = useState("");
  const [merchant, setMerchant] = useState<string | null>(null);
  const [rate, setRate] = useState("");
  const [capText, setCapText] = useState("");
  const [capPeriod, setCapPeriod] = useState<CapPeriod>("quarter");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const bad = rateError(rate);
    const cap = capText.trim() ? parseDollarsToCents(capText) : null;
    if (bad) {
      setError(bad);
      return;
    }
    if (capText.trim() && !cap) {
      setError("Enter the cap in dollars, like 1500");
      return;
    }
    if (matchType === "category" && !category) {
      setError("Pick a category");
      return;
    }
    if (matchType === "merchant" && !merchant) {
      setError("Pick a merchant from the list");
      return;
    }
    setError(null);
    const body: YourRuleIn = {
      match_type: matchType,
      category_slug: matchType === "category" || matchType === "portal" ? category || null : null,
      merchant_slug: matchType === "merchant" ? merchant : null,
      multiplier: rate.trim(),
      cap_amount_cents: cap,
      cap_period: cap ? capPeriod : null,
      valid_from: from || null,
      valid_to: to || null,
      note: note.trim() || null,
    };
    edit.mutate(
      () =>
        unwrap(
          api.POST("/api/v1/wallet/cards/{user_card_id}/terms/rules", {
            params: { path: { user_card_id: id } },
            body,
          }),
        ),
      {
        onSuccess: () => {
          setRate("");
          setCapText("");
          setNote("");
        },
      },
    );
  };

  return (
    <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2" aria-label="Add a rule">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="rule-type">Applies to</Label>
        <select
          id="rule-type"
          className={SELECT_CLASS}
          value={matchType}
          onChange={(e) => {
            setMatchType(e.target.value as YourRuleIn["match_type"]);
          }}
        >
          <option value="category">A category</option>
          <option value="merchant">A merchant</option>
          <option value="portal">Bookings through the card&apos;s portal</option>
          <option value="base">Everything else (base rate)</option>
        </select>
      </div>
      {matchType === "category" || matchType === "portal" ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="rule-category">
            Category{matchType === "portal" ? " (optional)" : ""}
          </Label>
          <select
            id="rule-category"
            className={SELECT_CLASS}
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
            }}
          >
            <option value="">{matchType === "portal" ? "All travel" : "Pick a category"}</option>
            {(categories.data ?? []).map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      ) : matchType === "merchant" ? (
        <MerchantInput
          value={merchantText}
          onChange={(text) => {
            setMerchantText(text);
            setMerchant(null);
          }}
          onPick={(m: MerchantInfo) => {
            setMerchantText(m.name);
            setMerchant(m.slug);
          }}
        />
      ) : (
        <div />
      )}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="rule-rate">Rate (points or % per $1)</Label>
        <Input
          id="rule-rate"
          inputMode="decimal"
          placeholder="3"
          value={rate}
          onChange={(e) => {
            setRate(e.target.value);
          }}
        />
      </div>
      <div className="flex gap-2">
        <div className="flex flex-1 flex-col gap-1.5">
          <Label htmlFor="rule-cap">Cap ($, optional)</Label>
          <Input
            id="rule-cap"
            inputMode="decimal"
            placeholder="No cap"
            value={capText}
            onChange={(e) => {
              setCapText(e.target.value);
            }}
          />
        </div>
        <div className="flex flex-1 flex-col gap-1.5">
          <Label htmlFor="rule-cap-period">Cap period</Label>
          <select
            id="rule-cap-period"
            className={SELECT_CLASS}
            value={capPeriod}
            disabled={!capText.trim()}
            onChange={(e) => {
              setCapPeriod(e.target.value as CapPeriod);
            }}
          >
            {CAP_PERIODS.map((p) => (
              <option key={p} value={p}>
                {periodLabel(p)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="flex gap-2">
        <div className="flex flex-1 flex-col gap-1.5">
          <Label htmlFor="rule-from">From (optional)</Label>
          <Input
            id="rule-from"
            type="date"
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
            }}
          />
        </div>
        <div className="flex flex-1 flex-col gap-1.5">
          <Label htmlFor="rule-to">Until (optional)</Label>
          <Input
            id="rule-to"
            type="date"
            value={to}
            onChange={(e) => {
              setTo(e.target.value);
            }}
          />
        </div>
      </div>
      <div className="flex flex-col gap-1.5 sm:col-span-2">
        <Label htmlFor="rule-note">Note (optional)</Label>
        <Input
          id="rule-note"
          maxLength={500}
          placeholder="e.g. Targeted offer in my account"
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
          }}
        />
      </div>
      {error || edit.isError ? (
        <p role="alert" className="text-sm text-destructive sm:col-span-2">
          {error ?? errorMessage(edit.error)}
        </p>
      ) : null}
      <div className="sm:col-span-2">
        <Button type="submit" disabled={edit.isPending}>
          Add rule
        </Button>
      </div>
    </form>
  );
}

function YourRules({ id, terms }: { id: string; terms: Terms }) {
  const edit = useEdit(id);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Your rules</CardTitle>
        <CardDescription>
          Bonuses your card has that the card data is missing (a targeted offer, a new category).
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {terms.your_rules.length > 0 ? (
          <ul className="flex flex-col divide-y text-sm">
            {terms.your_rules.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  {ruleText(r)}
                  <span className="block text-xs text-muted-foreground">
                    {[
                      r.valid_from ? `from ${r.valid_from}` : null,
                      r.valid_to ? `until ${r.valid_to}` : null,
                      r.note,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={edit.isPending}
                  onClick={() => {
                    edit.mutate(() =>
                      unwrap(
                        api.DELETE("/api/v1/wallet/cards/{user_card_id}/terms/rules/{rule_id}", {
                          params: { path: { user_card_id: id, rule_id: r.id } },
                        }),
                      ),
                    );
                  }}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
        <AddRuleForm id={id} />
      </CardContent>
    </Card>
  );
}

interface QuarterDraft {
  year: number;
  quarter: number;
  categories: string[];
  merchants: { slug: string; name: string }[];
  rate: string;
  capText: string;
  activation: boolean;
  note: string;
}

function QuarterForm({
  id,
  draft,
  onDone,
}: {
  id: string;
  draft: QuarterDraft;
  onDone: () => void;
}) {
  const edit = useEdit(id);
  const categories = useQuery({
    queryKey: ["catalog", "categories"],
    queryFn: () => unwrap(api.GET("/api/v1/catalog/categories")),
    staleTime: 10 * 60_000,
  });
  const [d, setD] = useState(draft);
  const [merchantText, setMerchantText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const quarters = upcomingQuarters(todayIso());

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const bad = rateError(d.rate);
    const cap = d.capText.trim() ? parseDollarsToCents(d.capText) : null;
    if (bad) {
      setError(bad);
      return;
    }
    if (d.capText.trim() && !cap) {
      setError("Enter the cap in dollars, like 1500");
      return;
    }
    if (d.categories.length === 0 && d.merchants.length === 0) {
      setError("Pick at least one category or merchant");
      return;
    }
    setError(null);
    const body: YourQuarterIn = {
      category_slugs: d.categories,
      merchant_slugs: d.merchants.map((m) => m.slug),
      multiplier: d.rate.trim(),
      cap_amount_cents: cap,
      requires_activation: d.activation,
      note: d.note.trim() || null,
    };
    edit.mutate(
      () =>
        unwrap(
          api.PUT("/api/v1/wallet/cards/{user_card_id}/terms/rotating/{year}/{quarter}", {
            params: { path: { user_card_id: id, year: d.year, quarter: d.quarter } },
            body,
          }),
        ),
      { onSuccess: onDone },
    );
  };

  return (
    <form
      onSubmit={onSubmit}
      className="flex flex-col gap-3 rounded-lg border p-3"
      aria-label="Quarter terms"
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="q-period">Quarter</Label>
          <select
            id="q-period"
            className={SELECT_CLASS}
            value={`${d.year}-${d.quarter}`}
            onChange={(e) => {
              const [year, quarter] = e.target.value.split("-").map(Number);
              if (year !== undefined && quarter !== undefined) setD({ ...d, year, quarter });
            }}
          >
            {quarters.map((q) => (
              <option key={`${q.year}-${q.quarter}`} value={`${q.year}-${q.quarter}`}>
                Q{q.quarter} {q.year}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="q-rate">Rate (per $1)</Label>
          <Input
            id="q-rate"
            inputMode="decimal"
            value={d.rate}
            onChange={(e) => {
              setD({ ...d, rate: e.target.value });
            }}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="q-cap">Quarterly cap ($)</Label>
          <Input
            id="q-cap"
            inputMode="decimal"
            placeholder="The card's usual cap"
            value={d.capText}
            onChange={(e) => {
              setD({ ...d, capText: e.target.value });
            }}
          />
        </div>
      </div>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="text-sm font-medium">Categories</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {(categories.data ?? []).map((c) => (
            <label key={c.slug} className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={d.categories.includes(c.slug)}
                onChange={(e) => {
                  setD({
                    ...d,
                    categories: e.target.checked
                      ? [...d.categories, c.slug]
                      : d.categories.filter((s) => s !== c.slug),
                  });
                }}
              />
              {c.name}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-col gap-1.5">
        <MerchantInput
          value={merchantText}
          onChange={setMerchantText}
          onPick={(m: MerchantInfo) => {
            if (!d.merchants.some((x) => x.slug === m.slug))
              setD({ ...d, merchants: [...d.merchants, { slug: m.slug, name: m.name }] });
            setMerchantText("");
          }}
        />
        {d.merchants.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {d.merchants.map((m) => (
              <Button
                key={m.slug}
                type="button"
                size="sm"
                variant="secondary"
                aria-label={`Remove ${m.name}`}
                onClick={() => {
                  setD({ ...d, merchants: d.merchants.filter((x) => x.slug !== m.slug) });
                }}
              >
                {m.name} ×
              </Button>
            ))}
          </div>
        ) : null}
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={d.activation}
          onChange={(e) => {
            setD({ ...d, activation: e.target.checked });
          }}
        />
        Needs activation each quarter
      </label>
      <Input
        aria-label="Note"
        maxLength={500}
        placeholder="Note (optional), e.g. from the issuer's email"
        value={d.note}
        onChange={(e) => {
          setD({ ...d, note: e.target.value });
        }}
      />
      {error || edit.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {error ?? errorMessage(edit.error)}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" disabled={edit.isPending}>
          Save quarter
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function quarterText(q: Quarter): string {
  const items = [...q.categories.map((c) => c.name), ...q.merchants.map((m) => m.name)];
  const rate = q.multiplier ? `${q.multiplier}x` : "Bonus";
  const cap = q.cap_amount_cents ? `, up to ${formatUsd(q.cap_amount_cents)}` : "";
  return `${rate} on ${items.join(", ") || "nothing yet"}${cap}${q.requires_activation ? " (activate)" : ""}`;
}

function Rotating({ id, terms }: { id: string; terms: Terms }) {
  const edit = useEdit(id);
  const [draft, setDraft] = useState<QuarterDraft | null>(null);
  const first = upcomingQuarters(todayIso())[0] ?? { year: 2026, quarter: 1 };
  const draftFrom = (q: Quarter): QuarterDraft => ({
    year: q.year,
    quarter: q.quarter,
    categories: q.categories.map((c) => c.slug),
    merchants: q.merchants,
    rate: q.multiplier ?? "5",
    capText: q.cap_amount_cents ? String(q.cap_amount_cents / 100) : "",
    activation: q.requires_activation,
    note: q.note ?? "",
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Rotating categories</CardTitle>
        <CardDescription>
          Enter a quarter&apos;s categories yourself, or replace ours for your card. Activate it on
          Wallet like any other quarter.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {terms.quarters.length > 0 ? (
          <ul className="flex flex-col divide-y text-sm">
            {terms.quarters.map((q) => (
              <li
                key={`${q.year}-${q.quarter}-${q.yours ? "y" : "c"}`}
                className="flex flex-wrap items-center justify-between gap-2 py-2"
              >
                <span className={q.replaced ? "text-muted-foreground line-through" : ""}>
                  <span className="font-medium">
                    Q{q.quarter} {q.year}
                  </span>{" "}
                  {q.yours ? <Badge variant="secondary">Yours</Badge> : null} {quarterText(q)}
                </span>
                <span className="flex gap-1">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setDraft(draftFrom(q));
                    }}
                  >
                    {q.yours ? "Edit" : "Change for my card"}
                  </Button>
                  {q.yours ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={edit.isPending}
                      onClick={() => {
                        edit.mutate(() =>
                          unwrap(
                            api.DELETE(
                              "/api/v1/wallet/cards/{user_card_id}/terms/rotating/{year}/{quarter}",
                              {
                                params: {
                                  path: { user_card_id: id, year: q.year, quarter: q.quarter },
                                },
                              },
                            ),
                          ),
                        );
                      }}
                    >
                      Remove
                    </Button>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No rotating quarters on this card yet.</p>
        )}
        {draft ? (
          <QuarterForm
            key={`${draft.year}-${draft.quarter}`}
            id={id}
            draft={draft}
            onDone={() => {
              setDraft(null);
            }}
          />
        ) : (
          <div>
            <Button
              variant="outline"
              onClick={() => {
                setDraft({
                  year: first.year,
                  quarter: first.quarter,
                  categories: [],
                  merchants: [],
                  rate: "5",
                  capText: "1500",
                  activation: true,
                  note: "",
                });
              }}
            >
              Add a quarter
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function CardTermsEditor() {
  const { id } = useParams<{ id: string }>();
  const terms = useQuery({
    queryKey: termsKey(id),
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/wallet/cards/{user_card_id}/terms", {
          params: { path: { user_card_id: id } },
        }),
      ),
  });
  const reset = useEdit(id);

  if (terms.isError) {
    return (
      <p role="alert" className="text-destructive">
        {errorMessage(terms.error)}
      </p>
    );
  }
  if (!terms.data) return <Skeleton className="h-96 w-full" />;
  const data = terms.data;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Edit {data.card_name}</h1>
          <p className="max-w-2xl text-muted-foreground">
            Your changes apply only to <strong>your</strong> copy of this card. They stay with your
            account and never change the shared card data or anyone else&apos;s results.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {data.customized ? (
            <Button
              variant="outline"
              disabled={reset.isPending}
              onClick={() => {
                reset.mutate(() =>
                  unwrap(
                    api.DELETE("/api/v1/wallet/cards/{user_card_id}/terms", {
                      params: { path: { user_card_id: id } },
                    }),
                  ),
                );
              }}
            >
              Undo all my edits
            </Button>
          ) : null}
          <Link href="/wallet" className="text-sm underline">
            Back to Wallet
          </Link>
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <CatalogRules id={id} terms={data} />
        <YourRules id={id} terms={data} />
      </div>
      <Rotating id={id} terms={data} />
    </div>
  );
}
