/**
 * Queries the Plan screens share. Keys match the web app's so a mutation anywhere
 * invalidates the same caches (PLANNER_KEY for the planner, WALLET_KEY for cards).
 */
import { unwrap } from "@rp/api-client";
import { HOUSEHOLD_KEY, PLANNER_KEY } from "@rp/shared/planner";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { Href } from "expo-router";

import { spendingInput, type SpendingState } from "@/features/plan/logic";
import { useDebouncedValue } from "@/features/plan/use-debounced-value";
import { api } from "@/lib/api";
import { CATALOG_KEY, WALLET_KEY } from "@/lib/keys";
import { routeHref } from "@/lib/links";

/** `{ member_id }` when a member is chosen; empty means the primary member. */
export function memberQuery(memberId: string): { member_id?: string } {
  return memberId ? { member_id: memberId } : {};
}

export const planKey = (memberId: string, months: 12 | 24) =>
  [...PLANNER_KEY, "plan", memberId, months] as const;
export const profileKey = (memberId: string) => [...PLANNER_KEY, "profile", memberId] as const;
export const applicationsKey = (memberId: string) =>
  [...PLANNER_KEY, "applications", memberId] as const;

export function usePlan(memberId: string, months: 12 | 24) {
  return useQuery({
    queryKey: planKey(memberId, months),
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/planner", { params: { query: { ...memberQuery(memberId), months } } }),
      ),
  });
}

export function useHouseholdMembers() {
  return useQuery({
    queryKey: HOUSEHOLD_KEY,
    queryFn: () => unwrap(api.GET("/api/v1/household/members")),
  });
}

/** Every verified catalog card by name (the same cache as the web's pickers). */
export function useCatalogCards() {
  return useQuery({
    queryKey: [...CATALOG_KEY, "cards", { sort: "name" }],
    queryFn: () =>
      unwrap(api.GET("/api/v1/catalog/cards", { params: { query: { sort: "name" } } })),
    staleTime: 10 * 60_000,
  });
}

export function useCategories() {
  return useQuery({
    queryKey: [...CATALOG_KEY, "categories"],
    queryFn: () => unwrap(api.GET("/api/v1/catalog/categories")),
    staleTime: 10 * 60_000,
  });
}

export function useWalletCards() {
  return useQuery({
    queryKey: WALLET_KEY,
    queryFn: () => unwrap(api.GET("/api/v1/wallet/cards")),
  });
}

function withQuery(path: string, params: Record<string, string | undefined>): Href {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  const qs = query.toString();
  return routeHref(qs ? `${path}?${qs}` : path);
}

/** Routes the Plan screens open. Card, explore and settings routes belong to other areas. */
export const planHref = {
  compare: (card?: string) => withQuery("/compare", { card }),
  /** Two cards you don't have, head to head (and against yours); empty picks both there. */
  twoCards: (a = "", b = "") =>
    withQuery("/compare", { card: a, vs: b, mode: a && b ? undefined : "two" }),
  whatIf: (add?: string) => withQuery("/what-if", { add }),
  applications: (member?: string) => withQuery("/applications", { member }),
  addApplication: (member?: string) => withQuery("/add-application", { member }),
  settings: (member?: string) => withQuery("/planner-settings", { member }),
  card: (slug: string) => `/card/${slug}` as Href,
  explore: "/explore" as Href,
};

/** How many applications are logged (null while loading), for the Tools row. */
export function useApplicationsCount(memberId: string): number | null {
  const apps = useApplications(memberId);
  return apps.data ? apps.data.applications.length : null;
}

export function useApplications(memberId: string) {
  return useQuery({
    queryKey: applicationsKey(memberId),
    queryFn: () =>
      unwrap(api.GET("/api/v1/planner/applications", { params: { query: memberQuery(memberId) } })),
  });
}

/** Close a sheet (it always has the Plan stack beneath it in the app). */
export function dismiss(router: { canGoBack: () => boolean; back: () => void }): void {
  if (router.canGoBack()) router.back();
}

/**
 * POST /recommendations/fit for `slugs` on a spending state, debounced so typing a budget
 * doesn't send a request per keystroke. `body` is null when there's nothing to send yet.
 * Compare, two-card compare and the card detail share the cache (same key, same body).
 */
export function useFit(
  slugs: readonly string[],
  spending: SpendingState,
  { delayMs = 400, enabled = true }: { delayMs?: number; enabled?: boolean } = {},
) {
  // Debounce a string so the settled value only changes when the request does.
  const settled = JSON.parse(useDebouncedValue(JSON.stringify({ slugs, spending }), delayMs)) as {
    slugs: string[];
    spending: SpendingState;
  };
  const input = spendingInput(settled.spending);
  const body =
    "error" in input || settled.slugs.length === 0 ? null : { ...input, card_slugs: settled.slugs };
  const query = useQuery({
    queryKey: ["recommendations", "fit", body],
    queryFn: () =>
      body
        ? unwrap(api.POST("/api/v1/recommendations/fit", { body }))
        : Promise.reject(new Error("Nothing to compare yet.")),
    enabled: enabled && body !== null,
    placeholderData: keepPreviousData,
  });
  return { query, body };
}
