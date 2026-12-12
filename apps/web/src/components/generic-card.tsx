import { CARD_ASPECT_RATIO, cardVisualColors } from "@rp/design-tokens";

import { cn } from "@/lib/utils";

export interface GenericCardProps {
  name: string;
  issuer: string;
  network: string;
  /** Hex color from the card's catalog `color` field. */
  color: string;
  nickname?: string | undefined;
  className?: string | undefined;
}

/**
 * OUR generic card visual (ground rule 4): a gradient from `color`, the card name, issuer
 * and network as plain text. Never issuer card art, logos, or any account number.
 */
export function GenericCard({
  name,
  issuer,
  network,
  color,
  nickname,
  className,
}: GenericCardProps) {
  const { from, to, text } = cardVisualColors(color);
  return (
    <figure
      role="img"
      aria-label={`${name} by ${issuer}, ${network}`}
      className={cn(
        "relative flex w-full max-w-sm select-none flex-col justify-between overflow-hidden rounded-2xl p-5 shadow-md",
        className,
      )}
      style={{
        aspectRatio: CARD_ASPECT_RATIO,
        backgroundImage: `linear-gradient(135deg, ${from}, ${to})`,
        color: text,
      }}
    >
      <div className="flex items-start justify-between gap-2 text-sm font-medium opacity-90">
        <span>{issuer}</span>
        {nickname ? <span className="truncate">{nickname}</span> : null}
      </div>
      <div className="flex items-end justify-between gap-3">
        <span className="text-lg leading-tight font-semibold">{name}</span>
        <span className="shrink-0 text-xs font-semibold tracking-wider uppercase">{network}</span>
      </div>
    </figure>
  );
}
