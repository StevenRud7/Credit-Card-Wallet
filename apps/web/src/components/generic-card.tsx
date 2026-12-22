import type { CSSProperties, ReactNode } from "react";

import { CARD_ASPECT_RATIO } from "@rp/design-tokens";

import {
  cardTheme,
  patternImage,
  themeBackground,
  type CardSize,
  type CardTheme,
  type CardTier,
} from "@rp/shared/card-themes";
import { cn } from "@/lib/utils";

export interface GenericCardProps {
  name: string;
  issuer: string;
  network: string;
  /** Hex color from the card's catalog `color` field. */
  color: string;
  nickname?: string | undefined;
  className?: string | undefined;
  /** The card's annual fee: $250+ makes a metal card, any fee a satin one. */
  annualFeeCents?: number | null | undefined;
  /** Force the premium (metal) look, whatever the fee. */
  tier?: CardTier | undefined;
  size?: CardSize | undefined;
  /** A subtle tilt and shine on hover (never with reduced motion). Default: on, except sm. */
  tilt?: boolean | undefined;
}

const SIZE: Record<CardSize, string> = {
  sm: "max-w-44",
  md: "max-w-sm",
  lg: "max-w-md",
};

/** Font sizes in container units: the card scales as one piece at every size. */
const TYPE: Record<CardSize, { name: string; small: string; pad: string }> = {
  sm: { name: "7.2cqw", small: "4.6cqw", pad: "7cqw 7.5cqw" },
  md: { name: "5.6cqw", small: "3.5cqw", pad: "6.2cqw 7cqw" },
  lg: { name: "5.4cqw", small: "3.3cqw", pad: "6.2cqw 7cqw" },
};

function Chip({ theme }: { theme: CardTheme }) {
  const [a, b] = theme.chip === "gold" ? ["#f1dc9c", "#b8924a"] : ["#eef0f3", "#9aa1ab"];
  const line = "rgba(0,0,0,0.22)";
  return (
    <span
      aria-hidden
      className="block"
      style={{
        width: "12.5cqw",
        height: "9.4cqw",
        borderRadius: "1.8cqw",
        backgroundImage: [
          `linear-gradient(90deg, transparent 31%, ${line} 31% 34%, transparent 34% 66%, ${line} 66% 69%, transparent 69%)`,
          `linear-gradient(0deg, transparent 30%, ${line} 30% 33%, transparent 33% 67%, ${line} 67% 70%, transparent 70%)`,
          `linear-gradient(135deg, ${a}, ${b} 60%, ${a})`,
        ].join(", "),
        boxShadow: "inset 0 0 0 1px rgba(0,0,0,0.18), 0 1px 1px rgba(0,0,0,0.15)",
      }}
    />
  );
}

/** A generic contactless glyph (four arcs), decorative. */
function Contactless() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      className="shrink-0"
      style={{ width: "5.6cqw", height: "5.6cqw" }}
    >
      <path d="M6.5 8.5a5 5 0 0 1 0 7" />
      <path d="M10 6.5a8.5 8.5 0 0 1 0 11" />
      <path d="M13.5 4.5a12 12 0 0 1 0 15" />
      <path d="M17 2.8a15 15 0 0 1 0 18.4" />
    </svg>
  );
}

/**
 * OUR generic card visual (ground rule 4): an abstract per-issuer look (see
 * @rp/shared/card-themes) from the card's `color`, with the card name, issuer and network as
 * plain text. Never issuer card art, logos, or any number.
 */
export function GenericCard({
  name,
  issuer,
  network,
  color,
  nickname,
  className,
  annualFeeCents,
  tier,
  size = "md",
  tilt,
}: GenericCardProps) {
  const theme = cardTheme({ issuer, color, name, annualFeeCents: annualFeeCents ?? 0, tier });
  const type = TYPE[size];
  const small = size === "sm";
  const motion = tilt ?? !small;
  const shadow =
    theme.text === "#ffffff" ? "0 1px 2px rgba(0,0,0,0.35)" : "0 1px 0 rgba(255,255,255,0.45)";

  const issuerText = (
    <span
      className={cn(
        "block truncate",
        theme.upperIssuer ? "font-semibold uppercase" : "font-medium",
      )}
      style={{ fontSize: type.small, letterSpacing: theme.upperIssuer ? "0.16em" : "0.01em" }}
    >
      {issuer}
    </span>
  );
  // Amex cards run on the issuer's own network: say it once.
  const sameAsIssuer =
    network.toLowerCase().replace(/[^a-z]/g, "") === issuer.toLowerCase().replace(/[^a-z]/g, "");
  const networkText = sameAsIssuer ? null : (
    <span
      className="block shrink-0 font-bold uppercase"
      style={{ fontSize: type.small, letterSpacing: "0.12em" }}
    >
      {network}
    </span>
  );
  const nameText = (
    <span className="block min-w-0">
      <span
        className="line-clamp-2 leading-[1.15] text-balance"
        style={{ fontSize: type.name, fontWeight: theme.nameWeight }}
      >
        {name}
      </span>
      {nickname ? (
        <span className="mt-[0.6cqw] block truncate italic" style={{ fontSize: type.small }}>
          {nickname}
        </span>
      ) : null}
    </span>
  );
  const chip = small ? null : <Chip theme={theme} />;
  const contactless = small ? null : <Contactless />;
  const row = (left: ReactNode, right: ReactNode, align = "items-start") => (
    <div className={cn("flex justify-between gap-[3cqw]", align)}>
      <div className="min-w-0">{left}</div>
      {right}
    </div>
  );

  let body: ReactNode;
  switch (theme.layout) {
    case "classic":
      body = (
        <>
          {row(issuerText, contactless)}
          {chip}
          {row(nameText, networkText, "items-end")}
        </>
      );
      break;
    case "stacked":
      body = (
        <>
          {row(nameText, contactless)}
          {chip}
          {row(issuerText, networkText, "items-end")}
        </>
      );
      break;
    case "split":
      body = (
        <>
          {row(issuerText, networkText)}
          {small ? null : (
            <div className="flex items-center gap-[3cqw]">
              {chip}
              {contactless}
            </div>
          )}
          {nameText}
        </>
      );
      break;
    case "minimal":
      body = (
        <>
          {small ? <span /> : row(chip, contactless, "items-center")}
          {row(
            nameText,
            <span className="flex max-w-[45%] shrink-0 flex-col items-end gap-[0.8cqw] text-right">
              {issuerText}
              {networkText}
            </span>,
            "items-end",
          )}
        </>
      );
      break;
  }

  const style: CSSProperties = {
    aspectRatio: CARD_ASPECT_RATIO,
    containerType: "inline-size",
    // Elliptical percentages keep the corners round at any width.
    borderRadius: "4.6% / 7.3%",
    backgroundImage: themeBackground(theme),
    color: theme.text,
    textShadow: shadow,
    boxShadow: `0 14px 28px -14px ${theme.stops[2]}cc, 0 2px 6px -2px rgba(0,0,0,0.25), inset 0 1px 0 rgba(255,255,255,0.22), inset 0 0 0 1px rgba(255,255,255,0.07)`,
  };

  return (
    <figure
      role="img"
      aria-label={`${name} by ${issuer}, ${network}`}
      data-issuer={theme.issuer}
      data-material={theme.material}
      className={cn(
        "group relative isolate m-0 w-full overflow-hidden select-none dark:ring-1 dark:ring-white/10",
        SIZE[size],
        motion &&
          "transition-transform duration-500 ease-out motion-safe:hover:[transform:perspective(900px)_rotateX(3deg)_rotateY(-5deg)_translateY(-2px)]",
        className,
      )}
      style={style}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-cover bg-center"
        style={{ backgroundImage: patternImage(theme) }}
      />
      {motion ? (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 -translate-x-1/3 opacity-0 transition duration-700 ease-out motion-safe:group-hover:translate-x-1/4 motion-safe:group-hover:opacity-100"
          style={{
            backgroundImage:
              "linear-gradient(105deg, transparent 35%, rgba(255,255,255,0.05) 48%, transparent 60%)",
          }}
        />
      ) : null}
      <div className="relative flex h-full flex-col justify-between" style={{ padding: type.pad }}>
        {body}
      </div>
    </figure>
  );
}
