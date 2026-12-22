import { cn } from "cn";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import type { ReactNode } from "react";

export type StatTone = "default" | "primary" | "success" | "warning" | "destructive";

const VALUE_TONE: Record<StatTone, string> = {
  default: "text-foreground",
  primary: "text-primary",
  success: "text-success",
  warning: "text-warning",
  destructive: "text-destructive",
};

const TREND_ICON = { up: ArrowUpRight, down: ArrowDownRight, flat: Minus } as const;

/**
 * One headline number. `tone` colors the value (keep it "default" unless the number is
 * good or bad news); the label always says what it means, so color is never the only cue.
 */
export function StatTile({
  label,
  value,
  hint,
  tone = "default",
  trend,
  icon,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  /** Short context under the value, e.g. "vs. your best card". */
  hint?: ReactNode;
  tone?: StatTone;
  /** Change vs. a previous period. `good` decides its color (up isn't always good). */
  trend?: { direction: "up" | "down" | "flat"; label: string; good?: boolean };
  icon?: ReactNode;
  className?: string;
}) {
  const TrendIcon = trend ? TREND_ICON[trend.direction] : null;
  return (
    <div
      className={cn(
        "flex flex-col gap-1 rounded-xl bg-card p-4 text-card-foreground shadow-xs ring-1 ring-foreground/8 sm:p-5",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2 text-sm font-medium text-muted-foreground">
        <span>{label}</span>
        {icon ? (
          <span aria-hidden="true" className="[&_svg]:size-4">
            {icon}
          </span>
        ) : null}
      </div>
      <div className={cn("text-2xl font-semibold tracking-tight tabular-nums", VALUE_TONE[tone])}>
        {value}
      </div>
      {trend && TrendIcon ? (
        <div
          className={cn(
            "flex items-center gap-1 text-xs font-medium",
            trend.good === undefined
              ? "text-muted-foreground"
              : trend.good
                ? "text-success"
                : "text-destructive",
          )}
        >
          <TrendIcon aria-hidden="true" className="size-3.5" />
          {trend.label}
        </div>
      ) : null}
      {hint ? <div className="text-xs text-muted-foreground">{hint}</div> : null}
    </div>
  );
}

/** A responsive row of StatTiles (2 columns on phones, up to `columns` on wide screens). */
export function StatGrid({
  children,
  columns = 4,
  className,
}: {
  children: ReactNode;
  columns?: 2 | 3 | 4 | 5;
  className?: string;
}) {
  const wide = { 2: "sm:grid-cols-2", 3: "sm:grid-cols-3", 4: "lg:grid-cols-4", 5: "lg:grid-cols-5" };
  return <div className={cn("grid grid-cols-2 gap-3 sm:gap-4", wide[columns], className)}>{children}</div>;
}
