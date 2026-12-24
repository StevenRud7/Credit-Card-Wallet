import { cn } from "cn";
import { CircleAlert, CircleCheck, Info, TriangleAlert, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export type NoticeTone = "info" | "warn" | "success" | "error";

const TONES: Record<NoticeTone, { box: string; icon: LucideIcon; iconColor: string }> = {
  info: { box: "bg-primary-soft", icon: Info, iconColor: "text-primary" },
  warn: { box: "bg-warning-soft", icon: TriangleAlert, iconColor: "text-warning" },
  success: { box: "bg-success-soft", icon: CircleCheck, iconColor: "text-success" },
  error: { box: "bg-destructive-soft", icon: CircleAlert, iconColor: "text-destructive" },
};

/**
 * A short message inside the page flow: a tip, a caveat, a heads-up. Errors use
 * role="alert" so screen readers announce them; the rest are plain text.
 */
export function InlineNotice({
  tone = "info",
  title,
  children,
  action,
  icon,
  className,
}: {
  tone?: NoticeTone;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  /** Override the tone's icon. */
  icon?: LucideIcon;
  className?: string;
}) {
  const t = TONES[tone];
  const Icon = icon ?? t.icon;
  return (
    <div
      role={tone === "error" ? "alert" : undefined}
      className={cn(
        "flex flex-wrap gap-x-3 gap-y-2 rounded-xl px-4 py-3 text-sm sm:flex-nowrap text-foreground ring-1 ring-foreground/5",
        t.box,
        className,
      )}
    >
      <Icon aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0", t.iconColor)} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children ? <div className="leading-relaxed text-foreground/85">{children}</div> : null}
      </div>
      {action ? <div className="basis-full pl-7 sm:basis-auto sm:shrink-0 sm:self-center sm:pl-0">{action}</div> : null}
    </div>
  );
}
