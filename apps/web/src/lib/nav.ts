import { ChartPie, CreditCard, House, Layers, Sparkles, type LucideIcon } from "lucide-react";

export interface NavItem {
  href: string;
  /** Short label for the desktop bar and the mobile tab bar. */
  label: string;
  /** One line for tooltips and screen readers. */
  description: string;
  icon: LucideIcon;
  /** Path prefixes that mark this item active. */
  matches: readonly string[];
}

/** The five primary destinations, in order. Everything else lives in the account menu. */
export const PRIMARY_NAV: readonly NavItem[] = [
  {
    href: "/",
    label: "Overview",
    description: "Your rewards at a glance and what to do next",
    icon: House,
    matches: [],
  },
  {
    href: "/wallet",
    label: "My cards",
    description: "The cards you have, their credits and benefits",
    icon: CreditCard,
    matches: ["/wallet"],
  },
  {
    href: "/coverage",
    label: "Coverage",
    description: "Where your cards overlap, where they leave gaps, and which card to use",
    icon: Layers,
    matches: ["/coverage", "/merchants"],
  },
  {
    href: "/spending",
    label: "Spending",
    description: "Your spending and what each purchase earned",
    icon: ChartPie,
    matches: ["/spending"],
  },
  {
    href: "/next",
    label: "Next card",
    description: "Which card to get next, and the full card catalog",
    icon: Sparkles,
    matches: ["/next", "/cards"],
  },
];

function underPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/** Whether `item` is the current destination for `pathname`. */
export function isNavActive(item: NavItem, pathname: string): boolean {
  if (item.href === "/") return pathname === "/";
  return [item.href, ...item.matches].some((prefix) => underPrefix(pathname, prefix));
}
