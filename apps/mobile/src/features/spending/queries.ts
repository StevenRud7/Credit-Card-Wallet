/**
 * Data hooks shared by Spending and Best card, with the web's query keys so invalidation
 * matches (see src/lib/keys.ts).
 */
import { unwrap } from "@rp/api-client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api";
import { CATALOG_KEY, HOUSEHOLD_KEY, TX_KEY, WALLET_KEY } from "@/lib/keys";

export function useWallet() {
  return useQuery({
    queryKey: WALLET_KEY,
    queryFn: () => unwrap(api.GET("/api/v1/wallet/cards")),
  });
}

export function useCategories() {
  return useQuery({
    queryKey: [...CATALOG_KEY, "categories"],
    queryFn: () => unwrap(api.GET("/api/v1/catalog/categories")),
    staleTime: 10 * 60_000,
  });
}

export function useHouseholdMembers() {
  return useQuery({
    queryKey: HOUSEHOLD_KEY,
    queryFn: () => unwrap(api.GET("/api/v1/household/members")),
  });
}

/** Catalog merchants for autocomplete (two characters or more). */
export function useMerchantSearch(text: string, limit = 8) {
  const query = text.trim();
  return useQuery({
    queryKey: [...CATALOG_KEY, "merchants", query, limit],
    queryFn: () =>
      unwrap(api.GET("/api/v1/catalog/merchants", { params: { query: { query, limit } } })),
    enabled: query.length >= 2,
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
  });
}

export interface BestCardQuery {
  merchant?: string;
  category?: string;
  amount_cents: number;
  portal: boolean;
}

/** Under ["transactions"] like the web: logging spending changes cap room. */
export const BEST_CARD_KEY = [...TX_KEY, "best-card"] as const;

export function useBestCard(query: BestCardQuery | null) {
  return useQuery({
    queryKey: [...BEST_CARD_KEY, query],
    queryFn: () =>
      unwrap(api.GET("/api/v1/rewards/best-card", { params: { query: query ?? undefined } })),
    enabled: query !== null && Boolean(query.merchant ?? query.category),
    placeholderData: keepPreviousData,
  });
}
