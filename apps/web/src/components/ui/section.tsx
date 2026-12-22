import { cn } from "cn";
import { useId, type ReactNode } from "react";

/**
 * A titled block of a page. `title` renders an h2 that labels the section for screen
 * readers. `card` wraps the content in a surface; leave it off for content that brings
 * its own cards (grids of tiles, lists of cards).
 */
export function Section({
  title,
  description,
  actions,
  card = false,
  children,
  className,
  id,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  card?: boolean;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  const headingId = useId();
  return (
    <section
      id={id}
      aria-labelledby={title ? headingId : undefined}
      className={cn("flex flex-col gap-4", className)}
    >
      {title || actions ? (
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <div className="flex min-w-0 flex-col gap-1">
            {title ? (
              <h2 id={headingId} className="text-lg font-semibold">
                {title}
              </h2>
            ) : null}
            {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
          </div>
          {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      {card ? (
        <div className="rounded-xl bg-card p-5 text-card-foreground shadow-xs ring-1 ring-foreground/8">
          {children}
        </div>
      ) : (
        children
      )}
    </section>
  );
}

/** Vertical rhythm between a page's sections. */
export function SectionStack({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex flex-col gap-10", className)}>{children}</div>;
}
