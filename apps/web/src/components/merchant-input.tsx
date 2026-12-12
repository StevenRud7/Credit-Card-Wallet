"use client";

import { unwrap, type components } from "@rp/api-client";
import { useQuery } from "@tanstack/react-query";
import { useDeferredValue, useId, useState, type KeyboardEvent } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";

export type MerchantInfo = components["schemas"]["MerchantInfo"];

/**
 * Merchant name with catalog autocomplete (ARIA combobox). Typing a name that isn't in the
 * catalog is fine: the user then picks the category themselves.
 */
export function MerchantInput({
  value,
  onChange,
  onPick,
  error,
}: {
  value: string;
  onChange: (text: string) => void;
  onPick: (merchant: MerchantInfo) => void;
  error?: string;
}) {
  const id = useId();
  const listId = `${id}-list`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const deferred = useDeferredValue(value.trim());
  const results = useQuery({
    queryKey: ["catalog", "merchants", deferred],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/catalog/merchants", { params: { query: { query: deferred, limit: 8 } } }),
      ),
    enabled: deferred.length >= 2,
    staleTime: 5 * 60_000,
  });
  const options = deferred.length >= 2 ? (results.data ?? []) : [];
  const expanded = open && options.length > 0;

  const pick = (m: MerchantInfo) => {
    onPick(m);
    setOpen(false);
    setActive(-1);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!expanded) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((i) => (i + 1) % options.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((i) => (i <= 0 ? options.length - 1 : i - 1));
    } else if (event.key === "Enter" && active >= 0) {
      event.preventDefault();
      const choice = options[active];
      if (choice) pick(choice);
    } else if (event.key === "Escape") {
      setOpen(false);
    }
  };

  return (
    <div className="relative flex flex-col gap-1.5">
      <Label htmlFor={id}>Merchant</Label>
      <Input
        id={id}
        role="combobox"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={expanded && active >= 0 ? `${listId}-${active}` : undefined}
        aria-invalid={error ? true : undefined}
        autoComplete="off"
        placeholder="Start typing, e.g. Costco"
        maxLength={200}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => {
          setOpen(true);
        }}
        onBlur={() => {
          // Let a click on an option land first.
          setTimeout(() => {
            setOpen(false);
          }, 150);
        }}
        onKeyDown={onKeyDown}
      />
      {expanded ? (
        <ul
          id={listId}
          role="listbox"
          className="absolute top-full z-20 mt-1 max-h-64 w-full overflow-auto rounded-lg border bg-popover p-1 text-sm shadow-md"
        >
          {options.map((m, i) => (
            <li
              key={m.slug}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={`flex cursor-pointer justify-between gap-2 rounded-md px-2 py-1.5 ${
                i === active ? "bg-muted" : "hover:bg-muted"
              }`}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(m);
              }}
            >
              <span>{m.name}</span>
              <span className="text-muted-foreground">{m.default_category.name}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
    </div>
  );
}
