"use client";

import { cn } from "cn";
import { CircleAlert, RotateCw } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Placeholder while data loads. Shape it like the content (`rows`, or `variant="tiles"`)
 * so the page doesn't jump when it arrives.
 */
export function LoadingBlock({
  label = "Loading",
  rows = 3,
  variant = "rows",
  className,
}: {
  /** Read out to screen readers. */
  label?: string;
  rows?: number;
  variant?: "rows" | "tiles" | "panel";
  className?: string;
}) {
  return (
    <div role="status" aria-live="polite" className={cn("w-full", className)}>
      <span className="sr-only">{label}…</span>
      {variant === "panel" ? (
        <Skeleton aria-hidden="true" className="h-64 w-full rounded-xl" />
      ) : variant === "tiles" ? (
        <div aria-hidden="true" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {Array.from({ length: rows }, (_, i) => (
            <Skeleton key={i} className="h-24 rounded-xl" />
          ))}
        </div>
      ) : (
        <div aria-hidden="true" className="flex flex-col gap-3">
          {Array.from({ length: rows }, (_, i) => (
            <Skeleton key={i} className="h-14 rounded-xl" />
          ))}
        </div>
      )}
    </div>
  );
}

/** Something failed to load. Say what, in plain words, and offer a retry when there is one. */
export function ErrorBlock({
  title = "We couldn't load this",
  children,
  onRetry,
  retrying = false,
  className,
}: {
  title?: ReactNode;
  /** The detail, e.g. `errorMessage(query.error)`. */
  children?: ReactNode;
  onRetry?: () => void;
  retrying?: boolean;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-start gap-3 rounded-xl bg-destructive-soft px-4 py-4 text-sm ring-1 ring-destructive/15 sm:flex-row sm:items-center",
        className,
      )}
    >
      <CircleAlert aria-hidden="true" className="size-5 shrink-0 text-destructive" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="font-semibold text-foreground">{title}</p>
        {children ? <div className="text-foreground/80">{children}</div> : null}
      </div>
      {onRetry ? (
        <Button variant="outline" size="sm" onClick={onRetry} disabled={retrying}>
          <RotateCw aria-hidden="true" className={cn(retrying && "animate-spin")} />
          Try again
        </Button>
      ) : null}
    </div>
  );
}
