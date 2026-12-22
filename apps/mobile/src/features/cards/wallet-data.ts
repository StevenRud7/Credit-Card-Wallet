/**
 * Data hooks and invalidation for the Cards area. Query keys and the keys each mutation
 * invalidates match the web app (wallet-panel, card-hub, card-trackers, card-terms-editor).
 */
import { unwrap, type components } from "@rp/api-client";
import { useQuery, type QueryClient } from "@tanstack/react-query";

import { api } from "@/lib/api";
import {
  CREDITS_KEY,
  feeKey,
  HOUSEHOLD_KEY,
  PLANNER_KEY,
  REWARDS_KEY,
  TX_KEY,
  WALLET_KEY,
} from "@/lib/keys";

export type WalletCard = components["schemas"]["WalletCard"];
export type Status = WalletCard["status"];

export const STATUS_LABEL: Record<Status, string> = {
  open: "Open",
  closed: "Closed",
  product_changed: "Product changed",
};

export const NO_NUMBERS_HINT = "No card or account numbers: they're never needed and are rejected.";

export function useWallet() {
  return useQuery({
    queryKey: WALLET_KEY,
    queryFn: () => unwrap(api.GET("/api/v1/wallet/cards")),
  });
}

export function useHouseholdMembers() {
  return useQuery({
    queryKey: HOUSEHOLD_KEY,
    queryFn: () => unwrap(api.GET("/api/v1/household/members")),
  });
}

/** True when the household has more than one member (show "Held by"). */
export function useIsHousehold(): boolean {
  return (useHouseholdMembers().data?.members.length ?? 0) > 1;
}

/** Card title: the nickname if there is one. */
export function cardTitle(card: WalletCard): string {
  return card.nickname ?? card.card.name;
}

/** After adding a card (web: AddCardDialog). */
export async function afterAdd(client: QueryClient): Promise<void> {
  await client.invalidateQueries({ queryKey: WALLET_KEY });
  await client.invalidateQueries({ queryKey: TX_KEY });
}

/** After editing a card's details (web: EditCard). Dates change past best-card picks. */
export async function afterEdit(client: QueryClient): Promise<void> {
  await client.invalidateQueries({ queryKey: WALLET_KEY });
  await client.invalidateQueries({ queryKey: HOUSEHOLD_KEY });
  await client.invalidateQueries({ queryKey: PLANNER_KEY });
  await client.invalidateQueries({ queryKey: TX_KEY });
}

/** After the Apple Pay switch, activations, a choice or removal: rewards are re-scored. */
export async function afterWalletChange(client: QueryClient): Promise<void> {
  await client.invalidateQueries({ queryKey: WALLET_KEY });
  await client.invalidateQueries({ queryKey: TX_KEY });
}

/** After marking credit usage (web: UsageForm). */
export async function afterCreditUsage(client: QueryClient, cardId: string): Promise<void> {
  await client.invalidateQueries({ queryKey: CREDITS_KEY });
  await client.invalidateQueries({ queryKey: REWARDS_KEY });
  await client.invalidateQueries({ queryKey: feeKey(cardId) });
}

/** "2026-12-23" for a Date, in local time (dates are calendar dates). */
export function toIso(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** A calendar date as a local Date at midnight. */
export function fromIso(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  if (y === undefined || m === undefined || d === undefined) return new Date();
  return new Date(y, m - 1, d);
}
