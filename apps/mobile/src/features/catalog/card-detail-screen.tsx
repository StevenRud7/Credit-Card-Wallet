/**
 * A catalog card's full terms (web: CardDetail): hero art, the headline numbers, earning,
 * credits, fees, sharing, issuer rules and sources. Issuer links are plain URLs opened in
 * the in-app browser: never referral or tracking links.
 */
import { ApiError, unwrap, type components } from "@rp/api-client";
import {
  baseEarn,
  bonusHeadline,
  bonusText,
  capText,
  creditText,
  earnLabel,
  feeText,
  orderedEarnLines,
  rate,
  rotatingText,
  topEarnLine,
  yearlyCreditCents,
} from "@rp/shared/card-format";
import { formatDate, formatUsd } from "@rp/shared/format";
import { CONFIDENCE, SHARING_SCOPE } from "@rp/shared/recommendations";
import { useQuery } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter, type Href } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { CardArt } from "@/components/card-art";
import { ReportSheet } from "@/features/catalog/report-sheet";
import { RatePill } from "@/features/cards/form";
import { ComparedWithYours } from "@/features/plan/compared-with-yours";
import { api } from "@/lib/api";
import { CATALOG_KEY } from "@/lib/keys";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";
import { LastVerified } from "@/ui/disclaimer";
import { Icon } from "@/ui/icon";
import { Row, Section } from "@/ui/list";
import { Screen } from "@/ui/screen";
import { EmptyState, ErrorState, Loading } from "@/ui/states";
import { Stat, StatRow } from "@/ui/stat";
import { Txt } from "@/ui/text";
import { SPACE, useTheme } from "@/ui/theme";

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

const CHANGE: Record<"monthly" | "quarterly" | "anytime" | "annually", string> = {
  monthly: "once a month",
  quarterly: "once a quarter",
  anytime: "any time",
  annually: "once a year",
};

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Plain http(s) links only, in the system's in-app browser (Safari View Controller). */
export function openLink(url: string): void {
  if (!/^https?:\/\//i.test(url)) return;
  void WebBrowser.openBrowserAsync(url, {
    presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET,
  });
}

function topRate(card: Detail): { value: string; label: string } | null {
  const top = topEarnLine(card.earn, card.name);
  if (top) return { value: rate(top.line.earn.multiplier, card.program.kind), label: top.label };
  const base = baseEarn(card.earn);
  return base ? { value: rate(base.multiplier, card.program.kind), label: earnLabel(base) } : null;
}

function everywhereText(base: Detail["earn"][number] | undefined, kind: Kind): string {
  if (!base) return "";
  return `; ${rate(base.multiplier, kind)} everything else${base.apple_pay_only ? " with Apple Pay" : ""}`;
}

function LinkRow({ url, title, subtitle }: { url: string; title: string; subtitle?: string }) {
  const { colors } = useTheme();
  return (
    <Row
      title={title}
      subtitle={subtitle}
      accessory={
        <Icon
          name={{ ios: "arrow.up.right.square", android: "open_in_new" }}
          size={16}
          color={colors.tertiaryLabel}
        />
      }
      accessibilityHint={`Opens ${hostOf(url)} in the browser`}
      onPress={() => {
        openLink(url);
      }}
    />
  );
}

function Body({ card, disclaimer }: { card: Detail; disclaimer: string }) {
  const router = useRouter();
  const [reporting, setReporting] = useState(false);
  const kind = card.program.kind;
  const top = topRate(card);
  const base = baseEarn(card.earn);
  const firstYear =
    card.first_year_fee_cents != null && card.first_year_fee_cents !== card.annual_fee_cents
      ? `${feeText(card.first_year_fee_cents)} the first year`
      : undefined;
  const credits = card.credits.filter((c) => c.unlock_spend_cents == null);
  const unlocked = card.credits.filter((c) => c.unlock_spend_cents != null);

  return (
    <>
      <View style={styles.hero}>
        <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <CardArt
            name={card.name}
            issuer={card.issuer}
            network={card.network}
            color={card.color}
            annualFeeCents={card.annual_fee_cents}
          />
        </View>
        <View style={styles.heading}>
          <Txt variant="title2" accessibilityRole="header">
            {card.name}
          </Txt>
          <Txt variant="subheadline" color="secondaryLabel">
            {[
              card.issuer,
              ...(card.network === card.issuer ? [] : [card.network]),
              card.program.name,
            ].join(" · ")}
          </Txt>
          <View style={styles.badges}>
            <LastVerified date={card.last_verified_on} />
            {card.status !== "available" ? (
              <Badge
                label={card.status === "discontinued" ? "Discontinued" : "Closed to new applicants"}
                tone="warning"
              />
            ) : null}
          </View>
        </View>
        <View style={styles.actions}>
          <Button
            title="I have this card"
            icon={{ ios: "plus", android: "add" }}
            block
            onPress={() => {
              router.push(`/add-card?slug=${encodeURIComponent(card.slug)}`);
            }}
          />
          <Button
            title="Try it in What if"
            variant="tinted"
            icon={{ ios: "wand.and.stars", android: "auto_fix_high" }}
            block
            onPress={() => {
              router.push(`/what-if?add=${encodeURIComponent(card.slug)}` as Href);
            }}
          />
        </View>
      </View>

      <StatRow>
        <Stat label="Annual fee" value={feeText(card.annual_fee_cents)} note={firstYear} />
        <Stat
          label="Top earn rate"
          value={top?.value ?? "–"}
          note={
            top
              ? `${top.label}${top.label !== "Everything else" ? everywhereText(base, kind) : ""}`
              : undefined
          }
        />
      </StatRow>
      <Stat
        label="Welcome offer"
        value={card.signup_bonus ? bonusHeadline(card.signup_bonus) : "None"}
        note={card.signup_bonus ? bonusText(card.signup_bonus) : undefined}
      />

      <Section
        title="Earning"
        prominent
        footer={
          card.exclusions.length > 0
            ? `Never bonus categories: ${card.exclusions.join(", ")}.`
            : undefined
        }
      >
        {orderedEarnLines(card.earn, card.name).map(({ key, earn: e, label }) => {
          const cap = capText(e, kind);
          return (
            <Row
              key={key}
              leading={<RatePill rate={rate(e.multiplier, kind)} />}
              title={label}
              subtitle={
                cap || e.notes || e.apple_pay_only ? (
                  <View style={styles.sub}>
                    {cap ? (
                      <Txt variant="subheadline" color="secondaryLabel">
                        {cap}
                      </Txt>
                    ) : null}
                    {e.notes ? (
                      <Txt variant="footnote" color="secondaryLabel">
                        {e.notes}
                      </Txt>
                    ) : null}
                    {e.apple_pay_only ? <Badge label="Apple Pay" tone="tint" /> : null}
                  </View>
                ) : undefined
              }
              accessibilityLabel={`${rate(e.multiplier, kind)} on ${label}${cap ? `, ${cap}` : ""}${e.apple_pay_only ? ", with Apple Pay" : ""}`}
            />
          );
        })}
      </Section>

      <ComparedWithYours slug={card.slug} name={card.name} />

      {card.choice_options.length > 0 ? (
        <Section title="Your choice category" kind="content">
          {card.choice_options.map((o) => (
            <Txt key={o.categories.join("|")} variant="subheadline">
              {o.change_frequency === "automatic"
                ? `Automatic: your top eligible category each billing cycle, from ${o.categories.join(", ")}. We work it out from the spending you log on the card.`
                : `Pick one of: ${o.categories.join(", ")}. You can change it ${CHANGE[o.change_frequency]} with the issuer. Tell us your pick on the card in your wallet so results use it.`}
            </Txt>
          ))}
        </Section>
      ) : null}

      {card.rotating || card.upcoming_rotating.length > 0 ? (
        <Section
          title="Rotating 5% categories"
          footer="Activate each quarter with the issuer; until then purchases earn the base rate."
        >
          {card.rotating ? (
            <Row title="This quarter" subtitle={rotatingText(card.rotating)} />
          ) : null}
          {card.upcoming_rotating.map((r) => (
            <Row key={`${r.year}-${r.quarter}`} title="Next" subtitle={rotatingText(r)} />
          ))}
        </Section>
      ) : null}

      {card.credits.length > 0 ? (
        <Section
          title="Credits and benefits"
          prominent
          footer={`Up to ${formatUsd(yearlyCreditCents(card.credits))} a year if every recurring credit is fully used (not counting credits you unlock by spending).`}
        >
          {credits.map((c) => (
            <Row key={c.name} title={c.name} subtitle={creditText(c)} />
          ))}
          {unlocked.map((c) => (
            <Row
              key={c.name}
              title={c.name}
              subtitle={creditText(c)}
              detail={<Badge label="Unlocked by spending" />}
            />
          ))}
        </Section>
      ) : null}

      {card.point_awards.length > 0 ? (
        <Section title="Point awards">
          {card.point_awards.map((a) => (
            <Row
              key={a.name}
              title={a.name}
              subtitle={`${a.points.toLocaleString("en-US")} ${a.program.name} points ${AWARD_FREQUENCY[a.frequency]}${a.unlock_spend_cents != null ? ` after ${formatUsd(a.unlock_spend_cents)} of spending` : ""} (about ${formatUsd(a.estimated_cents)} at ${a.program.default_cpp}¢ per point)${a.notes ? `. ${a.notes}` : ""}`}
            />
          ))}
        </Section>
      ) : null}

      {card.signup_bonus ? (
        <Section
          title="Welcome offer"
          kind="content"
          footer={card.signup_bonus.eligibility_notes ?? undefined}
        >
          <Txt variant="subheadline">{bonusText(card.signup_bonus)}</Txt>
        </Section>
      ) : null}

      <Section title="Fees">
        <Row title="Annual fee" detail={feeText(card.annual_fee_cents)} />
        {firstYear ? <Row title="First year" detail={feeText(card.first_year_fee_cents)} /> : null}
        <Row
          title="Foreign transactions"
          detail={card.fx_fee_bps == null ? "Unknown" : `${card.fx_fee_bps / 100}%`}
        />
        <Row
          title="Point value (default)"
          detail={`${card.program.default_cpp}¢`}
          subtitle="Per point, by default. You'll be able to set your own."
        />
      </Section>

      {card.pooling.length > 0 ? (
        <Section title="Point pooling" kind="content">
          {card.pooling.map((p) => (
            <Txt key={p.pools_into.slug} variant="subheadline">
              Points become {p.pools_into.name} (valued at {p.pools_into.default_cpp}¢) when you
              also hold {p.requires_any.join(" or ")}
              {p.household ? ", or a household member does" : ""}.
            </Txt>
          ))}
        </Section>
      ) : null}

      {card.household_sharing.length > 0 ? (
        <Section title="Sharing points with your household">
          {card.household_sharing.map((s) => {
            const sh = s.sharing;
            const text = sh
              ? `${SHARING_SCOPE[sh.scope]}${sh.max_recipients ? ` (up to ${sh.max_recipients})` : ""}${sh.allowed && !sh.fee_free && sh.fee ? `, fee: ${sh.fee}` : ""}.`
              : "Not researched yet.";
            return (
              <Row
                key={s.program.slug}
                title={s.program.name}
                subtitle={
                  <View style={styles.sub}>
                    <Txt variant="subheadline">{text}</Txt>
                    {sh?.conditions ? (
                      <Txt variant="footnote" color="secondaryLabel">
                        {sh.conditions}
                      </Txt>
                    ) : null}
                    {sh ? <Badge label={CONFIDENCE[sh.confidence]} /> : null}
                  </View>
                }
              />
            );
          })}
        </Section>
      ) : null}

      {card.transfer_partners.length > 0 ? (
        <Section
          title="Transfer partners"
          footer="1,000 points become 1,000 × the second number ÷ the first in partner points."
        >
          {card.transfer_partners.map((t) => (
            <Row
              key={`${t.from_program.slug}-${t.to_program.slug}-${t.ratio_from}-${t.ratio_to}`}
              title={
                <Txt color={t.applies_to_this_card ? "label" : "secondaryLabel"}>
                  {t.to_program.name}
                </Txt>
              }
              subtitle={[
                t.from_program.slug !== card.program.slug ? `via ${t.from_program.name}` : null,
                t.requires_any.length ? `Needs ${t.requires_any.join(" or ")}` : null,
                t.applies_to_this_card ? null : "Not with this card",
                t.notes,
              ]
                .filter(Boolean)
                .join(" · ")}
              detail={`${t.ratio_from}:${t.ratio_to}`}
              accessibilityLabel={`${t.to_program.name}, ${t.ratio_from} to ${t.ratio_to}${t.applies_to_this_card ? "" : ", not with this card"}`}
            />
          ))}
        </Section>
      ) : null}

      {card.issuer_rules.length > 0 ? (
        <Section title={`${card.issuer} application rules`}>
          {card.issuer_rules.map((r) => (
            <Row
              key={r.slug}
              title={r.name}
              subtitle={
                <View style={styles.sub}>
                  <Txt variant="subheadline">{r.explanation}</Txt>
                  <View style={styles.badges}>
                    <Badge label={CONFIDENCE[r.confidence]} />
                    {r.verified ? null : <Badge label="Still being confirmed" tone="warning" />}
                  </View>
                  {r.last_reviewed_on ? (
                    <Txt variant="footnote" color="secondaryLabel">
                      Reviewed {formatDate(r.last_reviewed_on)}
                    </Txt>
                  ) : null}
                </View>
              }
            />
          ))}
          {card.issuer_rules.flatMap((r) =>
            r.sources.map((url) => (
              <LinkRow key={`${r.slug}-${url}`} url={url} title={hostOf(url)} subtitle={r.name} />
            )),
          )}
        </Section>
      ) : null}

      {card.product_changes.length > 0 ? (
        <Section
          title="Product changes"
          footer="Issuers decide case by case; a product change never earns a welcome bonus."
        >
          {card.product_changes.map((p) => (
            <Row
              key={`${p.direction}-${p.card.slug}`}
              title={`${p.direction === "to" ? "Can change to" : "Can be changed from"} ${p.card.name}`}
              subtitle={
                [p.kind, p.confidence ? CONFIDENCE[p.confidence] : null, p.notes]
                  .filter(Boolean)
                  .join(" · ") || undefined
              }
              accessory={p.card.in_catalog ? "chevron" : undefined}
              onPress={
                p.card.in_catalog
                  ? () => {
                      router.push(`/card/${p.card.slug}`);
                    }
                  : undefined
              }
            />
          ))}
        </Section>
      ) : null}

      <Section title="Sources" footer="Verified against these pages.">
        {card.public_url ? <LinkRow url={card.public_url} title="Issuer's card page" /> : null}
        {card.sources.map((s) => (
          <LinkRow key={s.url} url={s.url} title={hostOf(s.url)} subtitle={SOURCE_KIND[s.kind]} />
        ))}
      </Section>

      <Section footer="Something here out of date or wrong?">
        <Row
          icon={{ ios: "exclamationmark.bubble", android: "feedback" }}
          title="Report outdated or incorrect data"
          accessory="chevron"
          onPress={() => {
            setReporting(true);
          }}
        />
      </Section>
      <Txt variant="caption1" color="secondaryLabel" center>
        {disclaimer}
      </Txt>
      {reporting ? (
        <ReportSheet
          slug={card.slug}
          name={card.name}
          onClose={() => {
            setReporting(false);
          }}
        />
      ) : null}
    </>
  );
}

export function CardDetailScreen() {
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const query = useQuery({
    queryKey: [...CATALOG_KEY, "card", slug],
    queryFn: () => unwrap(api.GET("/api/v1/catalog/cards/{slug}", { params: { path: { slug } } })),
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
  });
  let body;
  if (query.isPending) {
    body = <Loading label="Loading the card" />;
  } else if (query.isError) {
    const missing = query.error instanceof ApiError && query.error.status === 404;
    body = missing ? (
      <EmptyState
        icon={{ ios: "questionmark.square.dashed", android: "search_off" }}
        title="We don't have a verified card by that name"
        action={
          <Button
            title="Browse all cards"
            onPress={() => {
              router.replace("/explore");
            }}
          />
        }
      />
    ) : (
      <ErrorState error={query.error} onRetry={() => void query.refetch()} />
    );
  } else {
    body = <Body card={query.data.card} disclaimer={query.data.disclaimer} />;
  }
  return (
    <>
      <Stack.Screen options={{ title: query.data?.card.name ?? "Card" }} />
      <Screen disclaimer="issuer" onRefresh={() => query.refetch()}>
        {body}
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  hero: { gap: SPACE.lg },
  heading: { gap: SPACE.xs, paddingHorizontal: SPACE.xs },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.xs, alignItems: "center" },
  actions: { gap: SPACE.sm },
  sub: { gap: SPACE.xs },
});
