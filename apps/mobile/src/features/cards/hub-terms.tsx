/**
 * Your copy of a card's terms (web: CardTermsEditor): turn catalog rules off, add your own
 * rules, enter or replace rotating quarters, or undo all edits. Only your account changes.
 */
import { unwrap, type components } from "@rp/api-client";
import {
  CAP_PERIODS,
  periodLabel,
  rateError,
  ruleText,
  upcomingQuarters,
} from "@rp/shared/card-terms";
import { formatDate, formatUsd, parseDollarsToCents, todayIso } from "@rp/shared/format";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useDeferredValue, useState } from "react";
import { Alert, Pressable, StyleSheet, Switch, View } from "react-native";

import { FormSheet, InlineError, OptionalDateRow, SwipeToRemove } from "@/features/cards/form";
import { OptionRow, SwitchRow } from "@/features/plan/controls";
import { afterWalletChange } from "@/features/cards/wallet-data";
import { api } from "@/lib/api";
import { termsKey } from "@/lib/keys";
import { Badge } from "@/ui/badge";
import { Field } from "@/ui/field";
import { haptic } from "@/ui/haptics";
import { Icon } from "@/ui/icon";
import { Row, Section } from "@/ui/list";
import { errorMessage, ErrorState, Loading } from "@/ui/states";
import { Txt } from "@/ui/text";
import { SPACE, useTheme } from "@/ui/theme";

type Terms = components["schemas"]["CardTermsResponse"];
type YourRuleIn = components["schemas"]["YourRuleIn"];
type YourQuarterIn = components["schemas"]["YourQuarterIn"];
type Quarter = components["schemas"]["QuarterTermsOut"];
type CapPeriod = NonNullable<YourRuleIn["cap_period"]>;
type MatchType = YourRuleIn["match_type"];
type MerchantRef = components["schemas"]["MerchantRef"];

const MATCH_TYPES: { value: MatchType; label: string }[] = [
  { value: "category", label: "A category" },
  { value: "merchant", label: "A merchant" },
  { value: "portal", label: "Bookings through the card's portal" },
  { value: "base", label: "Everything else (base rate)" },
];

/** Every terms edit returns the new terms; rewards for this card may all change. */
function useEdit(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (run: () => Promise<Terms>) => run(),
    onSuccess: async (data) => {
      haptic.success();
      queryClient.setQueryData(termsKey(id), data);
      await afterWalletChange(queryClient);
    },
    onError: () => {
      haptic.error();
    },
  });
}

function useCategories() {
  return useQuery({
    queryKey: ["catalog", "categories"],
    queryFn: () => unwrap(api.GET("/api/v1/catalog/categories")),
    staleTime: 10 * 60_000,
  });
}

/** Merchant name with catalog suggestions (web: MerchantInput). */
function MerchantSearch({ onPick }: { onPick: (m: MerchantRef) => void }) {
  const [text, setText] = useState("");
  const deferred = useDeferredValue(text.trim());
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
  return (
    <>
      <Field
        label="Merchant"
        placeholder="Start typing, e.g. Costco"
        value={text}
        maxLength={200}
        autoCorrect={false}
        onChangeText={setText}
      />
      {options.map((m) => (
        <Row
          key={m.slug}
          title={m.name}
          subtitle={m.default_category.name}
          accessory={<Icon name={{ ios: "plus.circle", android: "add_circle" }} size={20} />}
          accessibilityLabel={`Pick ${m.name}`}
          onPress={() => {
            haptic.selection();
            onPick({ slug: m.slug, name: m.name });
            setText("");
          }}
        />
      ))}
    </>
  );
}

function RuleSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const edit = useEdit(id);
  const categories = useCategories();
  const [matchType, setMatchType] = useState<MatchType>("category");
  const [category, setCategory] = useState("");
  const [merchant, setMerchant] = useState<MerchantRef | null>(null);
  const [rate, setRate] = useState("");
  const [capText, setCapText] = useState("");
  const [capPeriod, setCapPeriod] = useState<CapPeriod>("quarter");
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const dirty =
    rate !== "" || capText !== "" || note !== "" || category !== "" || merchant !== null;

  const submit = () => {
    const bad = rateError(rate);
    const cap = capText.trim() ? parseDollarsToCents(capText) : null;
    if (bad) {
      setError(bad);
      return;
    }
    if (capText.trim() && !cap) {
      setError("Enter the cap in dollars, like 1500");
      return;
    }
    if (matchType === "category" && !category) {
      setError("Pick a category");
      return;
    }
    if (matchType === "merchant" && !merchant) {
      setError("Pick a merchant from the list");
      return;
    }
    setError(null);
    const body: YourRuleIn = {
      match_type: matchType,
      category_slug: matchType === "category" || matchType === "portal" ? category || null : null,
      merchant_slug: matchType === "merchant" ? (merchant?.slug ?? null) : null,
      multiplier: rate.trim(),
      cap_amount_cents: cap,
      cap_period: cap ? capPeriod : null,
      valid_from: from,
      valid_to: to,
      note: note.trim() || null,
    };
    edit.mutate(
      () =>
        unwrap(
          api.POST("/api/v1/wallet/cards/{user_card_id}/terms/rules", {
            params: { path: { user_card_id: id } },
            body,
          }),
        ),
      { onSuccess: onClose },
    );
  };

  const categoryOptions = (categories.data ?? []).map((c) => ({ value: c.slug, label: c.name }));
  return (
    <FormSheet
      visible
      title="Add a rule"
      saveLabel="Add rule"
      onClose={onClose}
      dirty={dirty}
      saving={edit.isPending}
      onSave={submit}
    >
      <Section
        title="Applies to"
        footer="A bonus your card has that the card data is missing (a targeted offer, a new category)."
      >
        <OptionRow
          label="Applies to"
          options={MATCH_TYPES}
          value={matchType}
          onChange={(v) => {
            setMatchType(v);
            setError(null);
          }}
        />
        {matchType === "category" ? (
          <OptionRow
            label="Category"
            options={[{ value: "", label: "Pick a category" }, ...categoryOptions]}
            value={category}
            onChange={setCategory}
          />
        ) : null}
        {matchType === "portal" ? (
          <OptionRow
            label="Category"
            options={[{ value: "", label: "All travel" }, ...categoryOptions]}
            value={category}
            onChange={setCategory}
          />
        ) : null}
        {matchType === "merchant" ? (
          merchant ? (
            <Row
              title="Merchant"
              detail={merchant.name}
              accessory={
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Choose a different merchant"
                  hitSlop={10}
                  onPress={() => {
                    setMerchant(null);
                  }}
                >
                  <Icon name={{ ios: "xmark.circle.fill", android: "cancel" }} size={18} />
                </Pressable>
              }
            />
          ) : (
            <MerchantSearch onPick={setMerchant} />
          )
        ) : null}
      </Section>
      <Section title="Rate" footer="Points per $1, or percent back on cash-back cards.">
        <Field
          label="Rate"
          placeholder="3"
          value={rate}
          keyboardType="decimal-pad"
          inputMode="decimal"
          onChangeText={setRate}
        />
        <Field
          label="Cap ($)"
          placeholder="No cap"
          value={capText}
          keyboardType="decimal-pad"
          inputMode="decimal"
          onChangeText={setCapText}
        />
        {capText.trim() ? (
          <OptionRow
            label="Cap period"
            options={CAP_PERIODS.map((p) => ({ value: p, label: periodLabel(p) }))}
            value={capPeriod}
            onChange={setCapPeriod}
          />
        ) : null}
      </Section>
      <Section title="When">
        <OptionalDateRow label="From" placeholder="Always" value={from} onChange={setFrom} />
        <OptionalDateRow
          label="Until"
          placeholder="No end"
          value={to}
          min={from ?? undefined}
          onChange={setTo}
        />
      </Section>
      <Section>
        <Field
          label="Note"
          placeholder="e.g. Targeted offer in my account"
          value={note}
          maxLength={500}
          onChangeText={setNote}
        />
      </Section>
      <InlineError message={error ?? (edit.isError ? errorMessage(edit.error) : null)} />
    </FormSheet>
  );
}

interface QuarterDraft {
  year: number;
  quarter: number;
  categories: string[];
  merchants: MerchantRef[];
  rate: string;
  capText: string;
  activation: boolean;
  note: string;
}

function QuarterSheet({
  id,
  draft,
  isNew,
  onClose,
}: {
  id: string;
  draft: QuarterDraft;
  isNew: boolean;
  onClose: () => void;
}) {
  const edit = useEdit(id);
  const categories = useCategories();
  const [d, setD] = useState(draft);
  const [showCats, setShowCats] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const quarters = upcomingQuarters(todayIso());
  const names = new Map((categories.data ?? []).map((c) => [c.slug, c.name]));

  const submit = () => {
    const bad = rateError(d.rate);
    const cap = d.capText.trim() ? parseDollarsToCents(d.capText) : null;
    if (bad) {
      setError(bad);
      return;
    }
    if (d.capText.trim() && !cap) {
      setError("Enter the cap in dollars, like 1500");
      return;
    }
    if (d.categories.length === 0 && d.merchants.length === 0) {
      setError("Pick at least one category or merchant");
      return;
    }
    setError(null);
    const body: YourQuarterIn = {
      category_slugs: d.categories,
      merchant_slugs: d.merchants.map((m) => m.slug),
      multiplier: d.rate.trim(),
      cap_amount_cents: cap,
      requires_activation: d.activation,
      note: d.note.trim() || null,
    };
    edit.mutate(
      () =>
        unwrap(
          api.PUT("/api/v1/wallet/cards/{user_card_id}/terms/rotating/{year}/{quarter}", {
            params: { path: { user_card_id: id, year: d.year, quarter: d.quarter } },
            body,
          }),
        ),
      { onSuccess: onClose },
    );
  };
  const chosen = d.categories.map((s) => names.get(s) ?? s);
  return (
    <FormSheet
      visible
      title={isNew ? "Add a quarter" : `Q${d.quarter} ${d.year}`}
      saveLabel="Save quarter"
      onClose={onClose}
      dirty={JSON.stringify(d) !== JSON.stringify(draft)}
      saving={edit.isPending}
      onSave={submit}
    >
      <Section>
        {isNew ? (
          <OptionRow
            label="Quarter"
            options={quarters.map((q) => ({
              value: `${q.year}-${q.quarter}`,
              label: `Q${q.quarter} ${q.year}`,
            }))}
            value={`${d.year}-${d.quarter}`}
            onChange={(v) => {
              const [year, quarter] = v.split("-").map(Number);
              if (year !== undefined && quarter !== undefined) setD({ ...d, year, quarter });
            }}
          />
        ) : (
          <Row title="Quarter" detail={`Q${d.quarter} ${d.year}`} />
        )}
        <Field
          label="Rate"
          value={d.rate}
          keyboardType="decimal-pad"
          inputMode="decimal"
          onChangeText={(rate) => {
            setD({ ...d, rate });
          }}
        />
        <Field
          label="Quarterly cap ($)"
          placeholder="The card's usual cap"
          value={d.capText}
          keyboardType="decimal-pad"
          inputMode="decimal"
          onChangeText={(capText) => {
            setD({ ...d, capText });
          }}
        />
      </Section>
      <Section title="Categories">
        <Row
          title={chosen.length > 0 ? chosen.join(", ") : "None picked"}
          accessory={
            <Icon
              name={{
                ios: showCats ? "chevron.up" : "chevron.down",
                android: showCats ? "expand_less" : "expand_more",
              }}
              size={13}
              weight="bold"
            />
          }
          accessibilityLabel={`Categories: ${chosen.join(", ") || "none picked"}`}
          accessibilityHint={showCats ? "Hide the categories" : "Show the categories"}
          onPress={() => {
            setShowCats((v) => !v);
          }}
        />
        {showCats
          ? (categories.data ?? []).map((c) => {
              const on = d.categories.includes(c.slug);
              return (
                <Row
                  key={c.slug}
                  title={c.name}
                  accessory={on ? "check" : <View style={styles.check} />}
                  accessibilityLabel={`${c.name}${on ? ", picked" : ""}`}
                  onPress={() => {
                    haptic.selection();
                    setD({
                      ...d,
                      categories: on
                        ? d.categories.filter((s) => s !== c.slug)
                        : [...d.categories, c.slug],
                    });
                  }}
                />
              );
            })
          : null}
      </Section>
      <Section title="Merchants">
        {d.merchants.map((m) => (
          <Row
            key={m.slug}
            title={m.name}
            accessory={
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${m.name}`}
                hitSlop={10}
                onPress={() => {
                  setD({ ...d, merchants: d.merchants.filter((x) => x.slug !== m.slug) });
                }}
              >
                <Icon name={{ ios: "minus.circle.fill", android: "remove_circle" }} size={20} />
              </Pressable>
            }
          />
        ))}
        <MerchantSearch
          onPick={(m) => {
            if (!d.merchants.some((x) => x.slug === m.slug)) {
              setD({ ...d, merchants: [...d.merchants, m] });
            }
          }}
        />
      </Section>
      <Section>
        <SwitchRow
          label="Needs activation each quarter"
          value={d.activation}
          onChange={(activation) => {
            setD({ ...d, activation });
          }}
        />
        <Field
          label="Note"
          placeholder="e.g. from the issuer's email"
          value={d.note}
          maxLength={500}
          onChangeText={(note) => {
            setD({ ...d, note });
          }}
        />
      </Section>
      <InlineError message={error ?? (edit.isError ? errorMessage(edit.error) : null)} />
    </FormSheet>
  );
}

function quarterText(q: Quarter): string {
  const items = [...q.categories.map((c) => c.name), ...q.merchants.map((m) => m.name)];
  const rate = q.multiplier ? `${q.multiplier}x` : "Bonus";
  const cap = q.cap_amount_cents ? `, up to ${formatUsd(q.cap_amount_cents)}` : "";
  return `${rate} on ${items.join(", ") || "nothing yet"}${cap}${q.requires_activation ? " (activate)" : ""}`;
}

function draftFrom(q: Quarter): QuarterDraft {
  return {
    year: q.year,
    quarter: q.quarter,
    categories: q.categories.map((c) => c.slug),
    merchants: q.merchants,
    rate: q.multiplier ?? "5",
    capText: q.cap_amount_cents ? String(q.cap_amount_cents / 100) : "",
    activation: q.requires_activation,
    note: q.note ?? "",
  };
}

function confirm(title: string, message: string, action: string, run: () => void) {
  Alert.alert(title, message, [
    { text: "Cancel", style: "cancel" },
    { text: action, style: "destructive", onPress: run },
  ]);
}

export function HubTerms({ id }: { id: string }) {
  const { colors } = useTheme();
  const edit = useEdit(id);
  const [addingRule, setAddingRule] = useState(false);
  const [quarter, setQuarter] = useState<{ draft: QuarterDraft; isNew: boolean } | null>(null);
  const terms = useQuery({
    queryKey: termsKey(id),
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/wallet/cards/{user_card_id}/terms", {
          params: { path: { user_card_id: id } },
        }),
      ),
  });
  if (terms.isError) return <ErrorState error={terms.error} onRetry={() => void terms.refetch()} />;
  if (!terms.data) return <Loading label="Loading the card's terms" />;
  const data = terms.data;
  const first = upcomingQuarters(todayIso())[0] ?? { year: 2026, quarter: 1 };

  return (
    <>
      <Section kind="content">
        <View style={styles.notice}>
          <Icon name={{ ios: "lock.shield", android: "shield" }} size={20} color={colors.tint} />
          <View style={styles.flex}>
            <Txt variant="headline">Only your copy changes</Txt>
            <Txt variant="subheadline" color="secondaryLabel">
              Edits to {data.card_name} stay with your account. They never change the shared card
              data or anyone else&apos;s results.
            </Txt>
          </View>
        </View>
      </Section>

      <Section
        title="From the card data"
        footer="Verified against the issuer's site. Turn a rule off if your card doesn't have it."
      >
        {data.catalog_rules.map((r) => (
          <Row
            key={r.id}
            title={<Txt color={r.hidden ? "secondaryLabel" : "label"}>{ruleText(r)}</Txt>}
            subtitle={
              r.notes || r.apple_pay_only || r.hidden ? (
                <View style={styles.sub}>
                  {r.notes ? (
                    <Txt variant="footnote" color="secondaryLabel">
                      {r.notes}
                    </Txt>
                  ) : null}
                  <View style={styles.badges}>
                    {r.apple_pay_only ? <Badge label="Apple Pay" tone="tint" /> : null}
                    {r.hidden ? <Badge label="Not on my card" /> : null}
                  </View>
                </View>
              ) : undefined
            }
            accessory={
              <Switch
                value={!r.hidden}
                disabled={edit.isPending}
                trackColor={{ true: colors.tint }}
                accessibilityLabel={`On my card: ${ruleText(r)}`}
                onValueChange={(on) => {
                  haptic.selection();
                  const p = { params: { path: { user_card_id: id, earn_rule_id: r.id } } };
                  edit.mutate(() =>
                    on
                      ? unwrap(
                          api.DELETE(
                            "/api/v1/wallet/cards/{user_card_id}/terms/hidden/{earn_rule_id}",
                            p,
                          ),
                        )
                      : unwrap(
                          api.PUT(
                            "/api/v1/wallet/cards/{user_card_id}/terms/hidden/{earn_rule_id}",
                            p,
                          ),
                        ),
                  );
                }}
              />
            }
          />
        ))}
      </Section>

      <Section
        title="Your rules"
        footer="Bonuses your card has that the card data is missing (a targeted offer, a new category). Swipe or tap one to remove it."
      >
        {data.your_rules.map((r) => {
          const when = [
            r.valid_from ? `from ${formatDate(r.valid_from)}` : null,
            r.valid_to ? `until ${formatDate(r.valid_to)}` : null,
            r.note,
          ]
            .filter(Boolean)
            .join(" · ");
          const askRemove = () => {
            confirm("Remove this rule?", ruleText(r), "Remove", () => {
              edit.mutate(() =>
                unwrap(
                  api.DELETE("/api/v1/wallet/cards/{user_card_id}/terms/rules/{rule_id}", {
                    params: { path: { user_card_id: id, rule_id: r.id } },
                  }),
                ),
              );
            });
          };
          return (
            <SwipeToRemove key={r.id} label={ruleText(r)} onRemove={askRemove}>
              <Row
                title={ruleText(r)}
                subtitle={when || undefined}
                accessory={<Badge label="Yours" />}
                accessibilityHint="Remove this rule"
                disabled={edit.isPending}
                onPress={askRemove}
              />
            </SwipeToRemove>
          );
        })}
        <Row
          icon={{ ios: "plus", android: "add" }}
          title="Add a rule…"
          onPress={() => {
            setAddingRule(true);
          }}
        />
      </Section>

      <Section
        title="Rotating categories"
        footer="Enter a quarter's categories yourself, or replace ours for your card. Mark it activated on the Overview like any other quarter."
      >
        {data.quarters.map((q) => (
          <Row
            key={`${q.year}-${q.quarter}-${q.yours ? "y" : "c"}`}
            title={
              <View style={styles.badges}>
                <Txt weight="600">
                  Q{q.quarter} {q.year}
                </Txt>
                {q.yours ? <Badge label="Yours" tone="tint" /> : null}
                {q.replaced ? <Badge label="Replaced by yours" /> : null}
              </View>
            }
            subtitle={quarterText(q)}
            accessory="chevron"
            accessibilityHint={q.yours ? "Edit or remove your quarter" : "Change it for your card"}
            onPress={() => {
              if (!q.yours) {
                setQuarter({ draft: draftFrom(q), isNew: false });
                return;
              }
              Alert.alert(`Q${q.quarter} ${q.year}`, quarterText(q), [
                {
                  text: "Edit",
                  onPress: () => {
                    setQuarter({ draft: draftFrom(q), isNew: false });
                  },
                },
                {
                  text: "Remove",
                  style: "destructive",
                  onPress: () => {
                    edit.mutate(() =>
                      unwrap(
                        api.DELETE(
                          "/api/v1/wallet/cards/{user_card_id}/terms/rotating/{year}/{quarter}",
                          {
                            params: {
                              path: { user_card_id: id, year: q.year, quarter: q.quarter },
                            },
                          },
                        ),
                      ),
                    );
                  },
                },
                { text: "Cancel", style: "cancel" },
              ]);
            }}
          />
        ))}
        {data.quarters.length === 0 ? <Row title="No rotating quarters on this card yet." /> : null}
        <Row
          icon={{ ios: "plus", android: "add" }}
          title="Add a quarter…"
          onPress={() => {
            setQuarter({
              draft: {
                year: first.year,
                quarter: first.quarter,
                categories: [],
                merchants: [],
                rate: "5",
                capText: "1500",
                activation: true,
                note: "",
              },
              isNew: true,
            });
          }}
        />
      </Section>

      {data.customized ? (
        <Section footer="Puts the card back to the verified card data.">
          <Row
            title="Undo all my edits…"
            destructive
            disabled={edit.isPending}
            onPress={() => {
              confirm(
                "Undo all your edits?",
                `${data.card_name} goes back to the verified card data. Your rules, hidden rules and quarters are removed.`,
                "Undo all",
                () => {
                  edit.mutate(() =>
                    unwrap(
                      api.DELETE("/api/v1/wallet/cards/{user_card_id}/terms", {
                        params: { path: { user_card_id: id } },
                      }),
                    ),
                  );
                },
              );
            }}
          />
        </Section>
      ) : null}
      {edit.isError && !addingRule && !quarter ? (
        <InlineError message={errorMessage(edit.error)} />
      ) : null}

      {addingRule ? (
        <RuleSheet
          id={id}
          onClose={() => {
            setAddingRule(false);
          }}
        />
      ) : null}
      {quarter ? (
        <QuarterSheet
          key={`${quarter.draft.year}-${quarter.draft.quarter}`}
          id={id}
          draft={quarter.draft}
          isNew={quarter.isNew}
          onClose={() => {
            setQuarter(null);
          }}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  notice: { flexDirection: "row", gap: SPACE.md, alignItems: "flex-start" },
  flex: { flex: 1, gap: 2 },
  sub: { gap: SPACE.xs },
  badges: { flexDirection: "row", gap: SPACE.xs, alignItems: "center", flexWrap: "wrap" },
  check: { width: 16 },
});
