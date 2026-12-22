import { cn } from "cn";
import { Check, ChevronRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { Progress } from "@/components/ui/progress";

export interface ChecklistItem {
  id: string;
  title: ReactNode;
  description?: ReactNode;
  done: boolean;
  /** Where to go to do it. The first undone item is highlighted as the next step. */
  href?: string;
  /** Link text for `href` (default "Start"). */
  cta?: string;
}

/**
 * Onboarding progress: a short list of steps with a progress bar. The first unfinished
 * step is emphasized as "the next thing to do".
 */
export function Checklist({
  title,
  items,
  className,
}: {
  title?: ReactNode;
  items: readonly ChecklistItem[];
  className?: string;
}) {
  const done = items.filter((i) => i.done).length;
  const nextId = items.find((i) => !i.done)?.id;
  const percent = items.length ? Math.round((done / items.length) * 100) : 0;
  return (
    <div
      className={cn(
        "flex flex-col gap-4 rounded-xl bg-card p-5 text-card-foreground shadow-xs ring-1 ring-foreground/8",
        className,
      )}
    >
      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-4">
          {title ? <h2 className="text-base font-semibold">{title}</h2> : <span />}
          <span className="text-sm text-muted-foreground tabular-nums">
            {done} of {items.length} done
          </span>
        </div>
        <Progress className="h-1.5" value={percent} aria-label={`${done} of ${items.length} steps done`} />
      </div>
      <ol className="flex flex-col gap-1">
        {items.map((item, index) => (
          <StepRow key={item.id} item={item} number={index + 1} isNext={item.id === nextId} />
        ))}
      </ol>
    </div>
  );
}

function StepRow({ item, number, isNext }: { item: ChecklistItem; number: number; isNext: boolean }) {
  const marker = (
    <span
      aria-hidden="true"
      className={cn(
        "flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
        item.done
          ? "bg-success text-white dark:text-background"
          : isNext
            ? "bg-primary text-primary-foreground"
            : "bg-muted text-muted-foreground",
      )}
    >
      {item.done ? <Check className="size-4" strokeWidth={3} /> : number}
    </span>
  );
  const body = (
    <span className="flex min-w-0 flex-1 flex-col">
      <span
        className={cn(
          "text-sm font-medium",
          item.done && "text-muted-foreground line-through decoration-muted-foreground/50",
        )}
      >
        {item.title}
        <span className="sr-only">{item.done ? " (done)" : isNext ? " (next step)" : ""}</span>
      </span>
      {item.description && !item.done ? (
        <span className="text-sm text-muted-foreground">{item.description}</span>
      ) : null}
    </span>
  );
  const row = cn(
    "flex min-h-11 items-center gap-3 rounded-lg px-2 py-2",
    isNext && "bg-primary-soft",
  );
  if (item.href && !item.done) {
    return (
      <li>
        <Link href={item.href} className={cn(row, "transition-colors hover:bg-muted")}>
          {marker}
          {body}
          <span className="flex items-center gap-0.5 text-sm font-medium text-primary">
            {item.cta ?? "Start"}
            <ChevronRight aria-hidden="true" className="size-4" />
          </span>
        </Link>
      </li>
    );
  }
  return (
    <li className={row}>
      {marker}
      {body}
    </li>
  );
}
