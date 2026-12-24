"use client";

import { ApiError, unwrap, type components } from "@rp/api-client";
import { useQuery } from "@tanstack/react-query";
import { CreditCard, SearchX } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";

import { CardCompareSummary } from "@/components/card-compare-summary";
import { SharingText } from "@/components/ecosystem-view";
import { GenericCard } from "@/components/generic-card";
import { LastVerifiedBadge } from "@/components/last-verified-badge";
import { ReportDataButton } from "@/components/report-data";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Section as PageSection } from "@/components/ui/section";
import { StatGrid, StatTile } from "@/components/ui/stat-tile";
import { LoadingBlock } from "@/components/ui/status-blocks";
import { api } from "@/lib/api";
import {
  baseEarn,
  bonusHeadline,
  bonusText,
  capText,
  creditText,
  earnLabel,
  orderedEarnLines,
  feeText,
  rate,
  topEarnLine,
  rotatingText,
  yearlyCreditCents,
} from "@rp/shared/card-format";
import { formatDate, formatUsd } from "@rp/shared/format";
import { compareTwoHref } from "@rp/shared/compare-view";
import { compareHref, nextHref } from "@rp/shared/next-card";
import { CONFIDENCE } from "@rp/shared/recommendations";
import { useHydrated } from "@/lib/use-hydrated";

type Detail = components["schemas"]["CatalogCardDetail"];
type Kind = Detail["program"]["kind"];
type Source = Detail["sources"][number];

const SOURCE_KIND: Record<Source["kind"], string> = {
  issuer_page: "Issuer page",
  reference_page: "Reference page",
  upstream_dataset: "Open dataset",
  press_release: "Press release",
  user_report: "User report",
};

const AWARD_FREQUENCY: Record<Detail["point_awards"][number]["frequency"], string> = {
  monthly: "each month",
  quarterly: "each quarter",
  semiannual: "every six months",
  annual: "each year",
  every_n_years: "every few years",
};

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <PageSection title={title} card className="text-sm">
      {children}
    </PageSection>
  );
}

/** The card's best earn line (highest rate that isn't the everywhere rate), for the header. */
function topRate(card: Detail): { value: string; label: string } | null {
  const top = topEarnLine(card.earn, card.name);
  if (top) return { value: rate(top.line.earn.multiplier, card.program.kind), label: top.label };
  const base = baseEarn(card.earn);
  return base ? { value: rate(base.multiplier, card.program.kind), label: earnLabel(base) } : null;
}

/** "; 2% everything else with Apple Pay" beside the top rate. */
function everywhereText(base: Detail["earn"][number] | undefined, kind: Kind): string {
  if (!base) return "";
  return `; ${rate(base.multiplier, kind)} everything else${base.apple_pay_only ? " with Apple Pay" : ""}`;
}

function DetailBody({ card, disclaimer }: { card: Detail; disclaimer: string }) {
  const kind = card.program.kind;
  const top = topRate(card);
  const base = baseEarn(card.earn);
  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-col gap-8 md:flex-row md:items-center">
        <div className="w-full max-w-md shrink-0 md:w-96">
          <GenericCard
            name={card.name}
            issuer={card.issuer}
            network={card.network}
            color={card.color}
            annualFeeCents={card.annual_fee_cents}
            size="lg"
          />
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          <Link
            href={nextHref({ tab: "browse" })}
            className="text-sm font-medium text-muted-foreground underline-offset-4 hover:underline"
          >
            All cards
          </Link>
          <h1 className="text-2xl font-semibold sm:text-3xl">{card.name}</h1>
          <p className="text-muted-foreground">
            {[
              card.issuer,
              ...(card.network === card.issuer ? [] : [card.network]),
              card.program.name,
            ].join(" · ")}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <LastVerifiedBadge date={card.last_verified_on} />
            {card.status !== "available" ? (
              <Badge variant="outline">
                {card.status === "discontinued" ? "Discontinued" : "Closed to new applicants"}
              </Badge>
            ) : null}
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button asChild size="lg">
              <Link href={compareHref(card.slug)}>Compare with my cards</Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link href={`/wallet?add=${card.slug}`}>I have this card</Link>
            </Button>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <Link
              href={nextHref({ tab: "what-if", add: card.slug })}
              className="inline-flex min-h-9 items-center underline underline-offset-2 pointer-coarse:min-h-11"
            >
              Try it in What if
            </Link>
            <Link
              href={compareTwoHref(card.slug)}
              className="inline-flex min-h-9 items-center underline underline-offset-2 pointer-coarse:min-h-11"
            >
              Compare with another card
            </Link>
            {card.public_url ? (
              <a
                href={card.public_url}
                rel="noopener noreferrer"
                className="inline-flex min-h-9 items-center underline underline-offset-2 pointer-coarse:min-h-11"
              >
                Issuer&apos;s card page
              </a>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">{disclaimer}</p>
        </div>
      </div>

      <StatGrid columns={3}>
        <StatTile
          label="Annual fee"
          value={feeText(card.annual_fee_cents)}
          hint={
            card.first_year_fee_cents != null && card.first_year_fee_cents !== card.annual_fee_cents
              ? `${feeText(card.first_year_fee_cents)} the first year`
              : undefined
          }
        />
        <StatTile
          label="Top earn rate"
          value={top?.value ?? "–"}
          hint={
            top
              ? `${top.label}${top.label !== "Everything else" ? everywhereText(base, kind) : ""}`
              : undefined
          }
        />
        <StatTile
          label="Welcome offer"
          value={card.signup_bonus ? bonusHeadline(card.signup_bonus) : "None"}
          hint={card.signup_bonus ? bonusText(card.signup_bonus) : undefined}
          className="col-span-2 sm:col-span-1"
        />
      </StatGrid>

      <CardCompareSummary slug={card.slug} />

      <div className="grid grid-cols-1 items-start gap-x-6 gap-y-8 lg:grid-cols-2">
        <Section title="Fees">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="text-muted-foreground">Annual fee</dt>
            <dd>{feeText(card.annual_fee_cents)}</dd>
            {card.first_year_fee_cents != null &&
            card.first_year_fee_cents !== card.annual_fee_cents ? (
              <>
                <dt className="text-muted-foreground">First year</dt>
                <dd>{feeText(card.first_year_fee_cents)}</dd>
              </>
            ) : null}
            <dt className="text-muted-foreground">Foreign transactions</dt>
            <dd>{card.fx_fee_bps == null ? "Unknown" : `${card.fx_fee_bps / 100}%`}</dd>
            <dt className="text-muted-foreground">Point value (default)</dt>
            <dd>
              {card.program.default_cpp}¢ per point{" "}
              <span className="text-muted-foreground">(you&apos;ll be able to set your own)</span>
            </dd>
          </dl>
        </Section>

        <Section title="Earning">
          <ul className="flex flex-col gap-2">
            {orderedEarnLines(card.earn, card.name).map(({ key, earn: e, label }) => {
              const cap = capText(e, kind);
              return (
                <li key={key}>
                  <span className="font-medium tabular-nums">{rate(e.multiplier, kind)}</span>{" "}
                  {label}
                  {e.apple_pay_only ? (
                    <Badge variant="secondary" className="ml-2 align-middle">
                      Apple Pay
                    </Badge>
                  ) : null}
                  {cap ? <span className="text-muted-foreground"> {cap}</span> : null}
                  {e.notes ? (
                    <span className="block text-xs text-muted-foreground">{e.notes}</span>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {card.exclusions.length > 0 ? (
            <p className="mt-3 text-muted-foreground">
              Never bonus categories: {card.exclusions.join(", ")}.
            </p>
          ) : null}
        </Section>

        {card.choice_options.length > 0 ? (
          <Section title="Your choice category">
            {card.choice_options.map((o) =>
              o.change_frequency === "automatic" ? (
                <p key={o.categories.join("|")}>
                  Automatic: your top eligible category each billing cycle, from{" "}
                  {o.categories.join(", ")}. We work it out from the spending you log on the card (a
                  billing cycle is treated as a calendar month).
                </p>
              ) : (
                <p key={o.categories.join("|")}>
                  Pick one of: {o.categories.join(", ")}. You can change it{" "}
                  {
                    {
                      monthly: "once a month",
                      quarterly: "once a quarter",
                      anytime: "any time",
                      annually: "once a year",
                    }[o.change_frequency]
                  }{" "}
                  with the issuer. Tell us your pick on the card in your wallet so results use it.
                </p>
              ),
            )}
          </Section>
        ) : null}

        {card.rotating || card.upcoming_rotating.length > 0 ? (
          <Section title="Rotating 5% categories">
            <ul className="flex flex-col gap-1">
              {card.rotating ? (
                <li>
                  <span className="font-medium">This quarter</span> — {rotatingText(card.rotating)}
                </li>
              ) : null}
              {card.upcoming_rotating.map((r) => (
                <li key={`${r.year}-${r.quarter}`}>
                  <span className="font-medium">Next</span> — {rotatingText(r)}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-muted-foreground">
              Activate each quarter with the issuer; until then purchases earn the base rate.
            </p>
          </Section>
        ) : null}

        {card.credits.length > 0 ? (
          <Section title="Credits and benefits">
            <ul className="flex flex-col gap-1">
              {card.credits
                .filter((c) => c.unlock_spend_cents == null)
                .map((c) => (
                  <li key={c.name}>
                    {c.name}: <span className="text-muted-foreground">{creditText(c)}</span>
                  </li>
                ))}
            </ul>
            <p className="mt-2 text-muted-foreground">
              Up to {formatUsd(yearlyCreditCents(card.credits))} a year if every recurring credit is
              fully used (not counting credits you unlock by spending).
            </p>
            {card.credits.some((c) => c.unlock_spend_cents != null) ? (
              <>
                <h3 className="mt-3 font-medium">Unlocked by spending</h3>
                <ul className="flex flex-col gap-1">
                  {card.credits
                    .filter((c) => c.unlock_spend_cents != null)
                    .map((c) => (
                      <li key={c.name}>
                        {c.name}: <span className="text-muted-foreground">{creditText(c)}</span>
                      </li>
                    ))}
                </ul>
              </>
            ) : null}
          </Section>
        ) : null}

        {card.point_awards.length > 0 ? (
          <Section title="Point awards">
            <ul className="flex flex-col gap-1">
              {card.point_awards.map((a) => (
                <li key={a.name}>
                  {a.name}: {a.points.toLocaleString("en-US")} {a.program.name} points{" "}
                  {AWARD_FREQUENCY[a.frequency]}
                  {a.unlock_spend_cents != null
                    ? ` after ${formatUsd(a.unlock_spend_cents)} of spending`
                    : ""}{" "}
                  <span className="text-muted-foreground">
                    (about {formatUsd(a.estimated_cents)} at {a.program.default_cpp}¢ per point)
                  </span>
                  {a.notes ? (
                    <span className="block text-xs text-muted-foreground">{a.notes}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          </Section>
        ) : null}

        {card.signup_bonus ? (
          <Section title="Welcome offer">
            <p>{bonusText(card.signup_bonus)}</p>
            {card.signup_bonus.eligibility_notes ? (
              <p className="mt-2 text-muted-foreground">{card.signup_bonus.eligibility_notes}</p>
            ) : null}
          </Section>
        ) : null}

        {card.pooling.length > 0 ? (
          <Section title="Point pooling">
            {card.pooling.map((p) => (
              <p key={p.pools_into.slug}>
                Points become {p.pools_into.name} (valued at {p.pools_into.default_cpp}¢) when you
                also hold {p.requires_any.join(" or ")}
                {p.household ? ", or a household member does" : ""}.
              </p>
            ))}
          </Section>
        ) : null}

        {card.household_sharing.length > 0 ? (
          <Section title="Sharing points with your household">
            <ul className="flex flex-col gap-3">
              {card.household_sharing.map((s) => (
                <li key={s.program.slug}>
                  <span className="block font-medium">{s.program.name}</span>
                  <SharingText sharing={s.sharing ?? null} />
                </li>
              ))}
            </ul>
          </Section>
        ) : null}

        {card.transfer_partners.length > 0 ? (
          <Section title="Transfer partners">
            <table className="w-full">
              <caption className="sr-only">Transfer partners and ratios</caption>
              <thead className="text-left text-muted-foreground">
                <tr>
                  <th scope="col" className="py-1 pr-3 font-medium">
                    Partner
                  </th>
                  <th scope="col" className="py-1 pr-3 font-medium">
                    Ratio
                  </th>
                  <th scope="col" className="py-1 font-medium">
                    Needs
                  </th>
                </tr>
              </thead>
              <tbody>
                {card.transfer_partners.map((t) => (
                  <tr
                    key={`${t.from_program.slug}-${t.to_program.slug}-${t.ratio_from}-${t.ratio_to}`}
                    className={
                      t.applies_to_this_card ? "border-t" : "border-t text-muted-foreground"
                    }
                  >
                    <th scope="row" className="py-1 pr-3 text-left font-normal">
                      {t.to_program.name}
                      {t.from_program.slug !== card.program.slug ? (
                        <span className="block text-xs text-muted-foreground">
                          via {t.from_program.name}
                        </span>
                      ) : null}
                      {t.notes ? (
                        <span className="block text-xs text-muted-foreground">{t.notes}</span>
                      ) : null}
                    </th>
                    <td className="py-1 pr-3 tabular-nums">
                      {t.ratio_from}:{t.ratio_to}
                    </td>
                    <td className="py-1">
                      {t.requires_any.length ? (
                        t.requires_any.join(" or ")
                      ) : (
                        <span className="whitespace-nowrap">Any card</span>
                      )}
                      {t.applies_to_this_card ? null : (
                        <span className="block text-xs">Not with this card</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-muted-foreground">
              1,000 points become 1,000 × the second number ÷ the first in partner points.
            </p>
          </Section>
        ) : null}

        {card.issuer_rules.length > 0 ? (
          <Section title={`${card.issuer} application rules`}>
            <ul className="flex flex-col gap-3">
              {card.issuer_rules.map((r) => (
                <li key={r.slug}>
                  <span className="font-medium">{r.name}</span>{" "}
                  <Badge variant="outline">{CONFIDENCE[r.confidence]}</Badge>
                  {r.verified ? null : (
                    <Badge variant="outline" className="ml-1">
                      Still being confirmed
                    </Badge>
                  )}
                  <span className="block">{r.explanation}</span>
                  <span className="block text-xs [overflow-wrap:anywhere] text-muted-foreground">
                    {r.last_reviewed_on ? `Reviewed ${formatDate(r.last_reviewed_on)}` : null}
                    {r.sources.map((url) => (
                      <a key={url} href={url} rel="noopener noreferrer" className="ml-2 underline">
                        {hostOf(url)}
                      </a>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}

        {card.product_changes.length > 0 ? (
          <Section title="Product changes">
            <ul className="flex flex-col gap-2">
              {card.product_changes.map((p) => (
                <li key={`${p.direction}-${p.card.slug}`}>
                  {p.direction === "to" ? "Can change to " : "Can be changed from "}
                  {p.card.in_catalog ? (
                    <Link href={`/cards/${p.card.slug}`} className="underline">
                      {p.card.name}
                    </Link>
                  ) : (
                    p.card.name
                  )}
                  {p.kind ? ` (${p.kind})` : ""}
                  {p.confidence ? (
                    <Badge variant="outline" className="ml-2">
                      {CONFIDENCE[p.confidence]}
                    </Badge>
                  ) : null}
                  {p.notes ? (
                    <span className="block text-xs text-muted-foreground">{p.notes}</span>
                  ) : null}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-muted-foreground">
              Issuers decide case by case; a product change never earns a welcome bonus.
            </p>
          </Section>
        ) : null}

        <Section title="Sources">
          <p className="mb-2 text-muted-foreground">Verified against:</p>
          <ul className="flex flex-col gap-1">
            {card.sources.map((s) => (
              <li key={s.url}>
                <Badge variant="secondary" className="mr-2">
                  {SOURCE_KIND[s.kind]}
                </Badge>
                <a href={s.url} rel="noopener noreferrer" className="break-all underline">
                  {hostOf(s.url)}
                </a>
              </li>
            ))}
          </ul>
        </Section>
      </div>

      <div className="flex flex-col items-start gap-2 border-t pt-6">
        <p className="text-sm text-muted-foreground">Something here out of date or wrong?</p>
        <ReportDataButton entityType="card" slug={card.slug} name={card.name} />
      </div>
    </div>
  );
}

export function CardDetail() {
  const { slug } = useParams<{ slug: string }>();
  const hydrated = useHydrated();
  const query = useQuery({
    queryKey: ["catalog", "card", slug],
    queryFn: () => unwrap(api.GET("/api/v1/catalog/cards/{slug}", { params: { path: { slug } } })),
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
  });
  // Late-hydrating (reads the URL): keep the first client render equal to the server's.
  if (!hydrated || query.isPending)
    return <LoadingBlock variant="panel" label="Loading the card" />;
  if (query.isError) {
    const missing = query.error instanceof ApiError && query.error.status === 404;
    return (
      <EmptyState
        icon={missing ? SearchX : CreditCard}
        title={
          missing ? "We don't have a verified card by that name" : "We couldn't load this card"
        }
        action={
          <Button asChild>
            <Link href={nextHref({ tab: "browse" })}>Browse all cards</Link>
          </Button>
        }
      />
    );
  }
  return <DetailBody card={query.data.card} disclaimer={query.data.disclaimer} />;
}
