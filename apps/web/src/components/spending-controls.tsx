"use client";

import { unwrap } from "@rp/api-client";
import { useQuery } from "@tanstack/react-query";

import { MemberPicker } from "@/components/member-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { profileFromRows, type ProfileRow } from "@rp/shared/recommendations";

/** Native selects (best on phones), sized like `Input` and 44px tall on touch screens. */
export const SELECT_CLASS =
  "h-9 rounded-lg border border-input bg-background px-2.5 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:h-11 dark:bg-input/30";

export interface SpendingState {
  source: "transactions" | "profile";
  rows: ProfileRow[];
  usagePct: number;
  /** null: the primary member. */
  memberId: string | null;
  /** "logged": only your own spending, no typical spending blended in. Default "auto". */
  basis?: "auto" | "logged";
}

export const DEFAULT_SPENDING: SpendingState = {
  source: "transactions",
  rows: [
    { category: "dining", dollars: "" },
    { category: "groceries", dollars: "" },
  ],
  usagePct: 50,
  memberId: null,
};

export interface SpendingInput {
  profile?: Record<string, number>;
  usage_pct: number;
  member_id?: string;
  /** "auto": blend in typical spending while little is logged (the API's default). */
  basis: "auto" | "logged";
}

/** The request fields for a spending state, or a message saying what to fix. */
export function spendingInput(state: SpendingState): SpendingInput | { error: string } {
  const base: SpendingInput = {
    basis: state.basis ?? "auto",
    usage_pct: state.usagePct,
    ...(state.memberId ? { member_id: state.memberId } : {}),
  };
  if (state.source === "transactions") return base;
  const result = profileFromRows(state.rows);
  if ("error" in result) return result;
  return { ...base, profile: result.profile };
}

/** The signed-in user's wallet cards (what-if lists them to remove). */
export function useWalletCards() {
  return useQuery({
    queryKey: ["wallet", "cards"],
    queryFn: () => unwrap(api.GET("/api/v1/wallet/cards")),
  });
}

/** Household member picker (every member, from /household/members). `null` = primary. */
export function MemberSelect({
  value,
  onChange,
  id = "member",
}: {
  value: string | null;
  onChange: (memberId: string | null) => void;
  id?: string;
}) {
  return (
    <MemberPicker
      id={id}
      value={value ?? ""}
      onChange={(memberId) => {
        onChange(memberId || null);
      }}
    />
  );
}

/** Where the spending comes from, the credit-usage percentage and the member. */
export function SpendingControls({
  value,
  onChange,
}: {
  value: SpendingState;
  onChange: (next: SpendingState) => void;
}) {
  const categories = useQuery({
    queryKey: ["catalog", "categories"],
    queryFn: () => unwrap(api.GET("/api/v1/catalog/categories")),
    staleTime: Infinity,
  });
  const set = (patch: Partial<SpendingState>) => {
    onChange({ ...value, ...patch });
  };
  const setRow = (i: number, patch: Partial<ProfileRow>) => {
    set({ rows: value.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  };

  return (
    <div className="flex flex-col gap-4 rounded-xl bg-card p-4 shadow-xs ring-1 ring-foreground/8 sm:p-5">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">Spending to use</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
          <label className="flex min-h-9 items-center gap-2 pointer-coarse:min-h-11">
            <input
              type="radio"
              name="spending-source"
              className="size-4 accent-primary"
              checked={value.source === "transactions"}
              onChange={() => {
                set({ source: "transactions" });
              }}
            />
            My last 12 months of spending
          </label>
          <label className="flex min-h-9 items-center gap-2 pointer-coarse:min-h-11">
            <input
              type="radio"
              name="spending-source"
              className="size-4 accent-primary"
              checked={value.source === "profile"}
              onChange={() => {
                set({ source: "profile" });
              }}
            />
            A yearly budget I enter
          </label>
        </div>
      </fieldset>

      {value.source === "profile" ? (
        <div className="flex flex-col gap-2">
          {value.rows.map((row, i) => (
            <div key={i} className="flex flex-wrap items-end gap-2">
              <div className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-none">
                <Label htmlFor={`profile-cat-${i}`} className="sr-only">
                  Category {i + 1}
                </Label>
                <select
                  id={`profile-cat-${i}`}
                  className={SELECT_CLASS}
                  value={row.category}
                  onChange={(e) => {
                    setRow(i, { category: e.target.value });
                  }}
                >
                  <option value="">Choose a category</option>
                  {(categories.data ?? []).map((c) => (
                    <option key={c.slug} value={c.slug}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor={`profile-amt-${i}`} className="sr-only">
                  Dollars a year for category {i + 1}
                </Label>
                <Input
                  id={`profile-amt-${i}`}
                  inputMode="decimal"
                  placeholder="$ a year"
                  className="w-32 pointer-coarse:h-11"
                  value={row.dollars}
                  onChange={(e) => {
                    setRow(i, { dollars: e.target.value });
                  }}
                />
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="pointer-coarse:h-11"
                aria-label={`Remove category ${i + 1}`}
                onClick={() => {
                  set({ rows: value.rows.filter((_, j) => j !== i) });
                }}
              >
                Remove
              </Button>
            </div>
          ))}
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="pointer-coarse:h-11"
              onClick={() => {
                set({ rows: [...value.rows, { category: "", dollars: "" }] });
              }}
            >
              Add a category
            </Button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="usage-pct">
            Credits you&apos;d use: <span className="tabular-nums">{value.usagePct}%</span>
          </Label>
          <input
            id="usage-pct"
            type="range"
            min={0}
            max={100}
            step={5}
            value={value.usagePct}
            className="h-9 w-48 accent-primary pointer-coarse:h-11"
            onChange={(e) => {
              set({ usagePct: Number(e.target.value) });
            }}
          />
        </div>
        <MemberSelect
          value={value.memberId}
          onChange={(memberId) => {
            set({ memberId });
          }}
        />
      </div>
    </div>
  );
}
