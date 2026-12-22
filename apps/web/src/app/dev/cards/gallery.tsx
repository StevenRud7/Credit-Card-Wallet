"use client";

import { unwrap, type CatalogCard } from "@rp/api-client";
import { useQuery } from "@tanstack/react-query";

import { GenericCard } from "@/components/generic-card";
import { LastVerifiedBadge } from "@/components/last-verified-badge";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { formatUsd } from "@rp/shared/format";

function Visual({ card, size }: { card: CatalogCard; size: "sm" | "md" | "lg" }) {
  return (
    <GenericCard
      name={card.name}
      issuer={card.issuer}
      network={card.network}
      color={card.color}
      annualFeeCents={card.annual_fee_cents}
      size={size}
    />
  );
}

/** Every real catalog card at sm, md and lg (a design check page). */
export function CardGallery() {
  const query = useQuery({
    queryKey: ["catalog-cards", "gallery"],
    queryFn: () => unwrap(api.GET("/api/v1/catalog/cards")),
  });
  if (query.isPending) return <Skeleton className="h-64 w-full" />;
  if (query.isError) return <p role="alert">Couldn&apos;t load the catalog.</p>;

  const cards = [...query.data.cards].sort(
    (a, b) => a.issuer.localeCompare(b.issuer) || a.name.localeCompare(b.name),
  );
  const firstPerIssuer = cards.filter(
    (c, i) => cards.findIndex((d) => d.issuer === c.issuer) === i,
  );

  return (
    <div className="flex flex-col gap-10">
      <section className="flex flex-col gap-4" aria-labelledby="sizes">
        <h2 id="sizes" className="text-lg font-semibold">
          One card per issuer, at every size
        </h2>
        <ul className="flex flex-col gap-6">
          {firstPerIssuer.map((card) => (
            <li key={card.slug} className="flex flex-wrap items-end gap-4">
              <div className="w-44">
                <Visual card={card} size="sm" />
              </div>
              <div className="w-full max-w-sm">
                <Visual card={card} size="md" />
              </div>
              <div className="w-full max-w-md">
                <Visual card={card} size="lg" />
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-4" aria-labelledby="all">
        <h2 id="all" className="text-lg font-semibold">
          The whole catalog ({cards.length} cards)
        </h2>
        <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {cards.map((card) => (
            <li key={card.slug} className="flex flex-col gap-2">
              <Visual card={card} size="md" />
              <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                <span>
                  {card.annual_fee_cents === null
                    ? "Fee not listed"
                    : `${formatUsd(card.annual_fee_cents)} a year`}
                </span>
                <LastVerifiedBadge date={card.last_verified_on} />
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-4" aria-labelledby="small">
        <h2 id="small" className="text-lg font-semibold">
          Small (lists and pickers)
        </h2>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {cards.map((card) => (
            <li key={card.slug}>
              <Visual card={card} size="sm" />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
