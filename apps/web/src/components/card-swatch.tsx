import { CARD_ASPECT_RATIO } from "@rp/design-tokens";

import { cardTheme, themeBackground } from "@rp/shared/card-themes";
import { cn } from "@/lib/utils";

/**
 * A tiny card-shaped chip in the card's generic look (the same per-issuer theme as
 * `GenericCard`, without text), for lists and table rows. Decorative: put the card's
 * name next to it.
 */
export function CardSwatch({
  issuer,
  color,
  name,
  annualFeeCents,
  className,
}: {
  issuer: string;
  color: string;
  name?: string;
  annualFeeCents?: number | null;
  className?: string;
}) {
  const theme = cardTheme({ issuer, color, name, annualFeeCents: annualFeeCents ?? 0 });
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-block w-8 shrink-0 shadow-xs ring-1 ring-foreground/10 dark:ring-white/15",
        className,
      )}
      style={{
        aspectRatio: CARD_ASPECT_RATIO,
        borderRadius: "12% / 19%",
        backgroundImage: themeBackground(theme),
      }}
    />
  );
}
