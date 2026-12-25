/**
 * Per-purchase Apple Pay (web and mobile spending forms).
 *
 * Only cards with Apple Pay-only rates (Apple Card) ask. Bills (a category, or its parent,
 * with `apple_pay_accepted: false`) never get Apple Pay rates, so the form explains instead
 * of asking. The choice is sent as `paid_with_apple_pay`: true/false once the user picks,
 * null to follow the card's own setting.
 */
export interface ApplePayCard {
  apple_pay_rules: boolean;
  pays_with_apple_pay: boolean;
}

export interface ApplePayCategory {
  slug: string;
  name: string;
  parent: string | null;
  apple_pay_accepted: boolean;
}

export type ApplePayOption =
  { kind: "none" } | { kind: "bill"; category: string } | { kind: "choose"; cardDefault: boolean };

/** The bill category (itself or a parent) that rules out Apple Pay, if any. */
function billCategory(
  slug: string,
  categories: readonly ApplePayCategory[],
): ApplePayCategory | undefined {
  const bySlug = new Map(categories.map((c) => [c.slug, c]));
  const seen = new Set<string>();
  let current = bySlug.get(slug);
  while (current && !seen.has(current.slug)) {
    if (!current.apple_pay_accepted) return current;
    seen.add(current.slug);
    current = current.parent ? bySlug.get(current.parent) : undefined;
  }
  return undefined;
}

export function applePayOption(
  card: ApplePayCard | undefined,
  categorySlug: string,
  categories: readonly ApplePayCategory[],
): ApplePayOption {
  if (!card?.apple_pay_rules) return { kind: "none" };
  const bill = categorySlug ? billCategory(categorySlug, categories) : undefined;
  if (bill) return { kind: "bill", category: bill.name };
  return { kind: "choose", cardDefault: card.pays_with_apple_pay };
}

/** The switch's value: the user's pick, or the card's setting until they pick. */
export function applePayValue(option: ApplePayOption, choice: boolean | null): boolean {
  return option.kind === "choose" ? (choice ?? option.cardDefault) : false;
}

/** What to send as `paid_with_apple_pay`. */
export function paidWithApplePay(option: ApplePayOption, choice: boolean | null): boolean | null {
  return option.kind === "choose" ? choice : null;
}

/** "Utilities earn this card's 1% rate: Apple Pay usually isn't possible for bills." */
export function billNote(option: Extract<ApplePayOption, { kind: "bill" }>): string {
  return `${option.category} earn this card's regular rate: bills usually can't be paid with Apple Pay.`;
}
