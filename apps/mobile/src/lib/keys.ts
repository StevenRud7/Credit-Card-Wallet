/**
 * Query keys, the same as the web app's so invalidation rules read the same. Anything under
 * TX_KEY refreshes when spending changes; anything under WALLET_KEY when cards change.
 */
export { HOUSEHOLD_KEY, PLANNER_KEY } from "@rp/shared/planner";

export const WALLET_KEY = ["wallet", "cards"] as const;
export const TX_KEY = ["transactions"] as const;
export const QUICK_ADD_KEY = ["quick-add"] as const;
export const RECURRING_KEY = ["recurring"] as const;
export const REWARDS_KEY = [...TX_KEY, "rewards"] as const;
export const COVERAGE_KEY = [...REWARDS_KEY, "coverage"] as const;
export const CREDITS_KEY = ["credits"] as const;
export const creditsKey = (id: string) => [...CREDITS_KEY, "card", id] as const;
export const feeKey = (id: string) => ["cards", id, "fee-check"] as const;
export const bonusKey = (id: string) => ["cards", id, "signup-bonus"] as const;
export const termsKey = (id: string) => ["wallet", "terms", id] as const;
export const CATALOG_KEY = ["catalog"] as const;
export const VALUATIONS_KEY = ["me", "valuations"] as const;
export const ME_KEY = ["me"] as const;
