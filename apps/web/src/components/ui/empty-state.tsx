import { cn } from "cn";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/**
 * What to show when there's nothing yet. Teach, don't apologize: say what will appear
 * here and give the one action that gets the user there.
 */
export function EmptyState({
  icon: Icon,
  title,
  children,
  action,
  secondaryAction,
  headingLevel = 2,
  className,
}: {
  icon?: LucideIcon;
  title: ReactNode;
  /** One or two sentences: what this space is for and how to fill it. */
  children?: ReactNode;
  /** The single primary next step, usually a `<Button asChild><Link/></Button>`. */
  action?: ReactNode;
  secondaryAction?: ReactNode;
  /** Use 3 when the empty state sits inside a `Section` (which owns the h2). */
  headingLevel?: 2 | 3;
  className?: string;
}) {
  const Heading = headingLevel === 3 ? "h3" : "h2";
  return (
    <div
      className={cn(
        "flex flex-col items-center rounded-2xl border border-dashed bg-card/60 px-6 py-12 text-center",
        className,
      )}
    >
      {Icon ? (
        <div className="mb-4 flex size-12 items-center justify-center rounded-2xl bg-primary-soft text-primary">
          <Icon aria-hidden="true" className="size-6" />
        </div>
      ) : null}
      <Heading className="text-lg font-semibold">{title}</Heading>
      {children ? (
        <div className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">{children}</div>
      ) : null}
      {action || secondaryAction ? (
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          {action}
          {secondaryAction}
        </div>
      ) : null}
    </div>
  );
}
