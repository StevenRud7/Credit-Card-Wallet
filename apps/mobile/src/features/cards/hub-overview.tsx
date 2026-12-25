/**
 * The card hub's Overview (web: CardStateControls, ApplePayControl, EarnRules, Details,
 * RemoveCard): rotating activation, the choice category, the Apple Pay switch, what it
 * earns, details and removal.
 */
import { unwrap } from "@rp/api-client";
import { earnLines } from "@rp/shared/card-hub";
import { formatDate, todayIso } from "@rp/shared/format";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Alert, StyleSheet, Switch, View } from "react-native";

import { InlineError, RatePill } from "@/features/cards/form";
import { SwitchRow } from "@/features/plan/controls";
import {
  afterWalletChange,
  cardTitle,
  STATUS_LABEL,
  useIsHousehold,
  type WalletCard,
} from "@/features/cards/wallet-data";
import { api } from "@/lib/api";
import { termsKey } from "@/lib/keys";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";
import { haptic } from "@/ui/haptics";
import { Row, Section } from "@/ui/list";
import { errorMessage, ErrorState, Loading } from "@/ui/states";
import { Txt } from "@/ui/text";
import { SPACE, useTheme } from "@/ui/theme";

const CHANGE_LABEL = {
  monthly: "once a month",
  quarterly: "once a quarter",
  anytime: "any time",
  annually: "once a year",
  automatic: "automatically",
} as const;

function Rotating({ item }: { item: WalletCard }) {
  const queryClient = useQueryClient();
  const { colors } = useTheme();
  const activate = useMutation({
    mutationFn: ({ year, quarter, on }: { year: number; quarter: number; on: boolean }) => {
      const params = { params: { path: { user_card_id: item.id, year, quarter } } };
      return on
        ? unwrap(
            api.PUT("/api/v1/wallet/cards/{user_card_id}/activations/{year}/{quarter}", params),
          )
        : unwrap(
            api.DELETE("/api/v1/wallet/cards/{user_card_id}/activations/{year}/{quarter}", params),
          );
    },
    onSuccess: () => afterWalletChange(queryClient),
    onError: () => {
      haptic.error();
    },
  });
  if (item.rotating.length === 0) return null;
  const needsActivation = item.rotating.some((q) => q.current && !q.activated);
  return (
    <Section
      title="Rotating categories"
      footer={
        needsActivation
          ? "Activate each quarter with the issuer, then turn it on here so we count the bonus."
          : "Activate each quarter with the issuer, then turn it on here."
      }
    >
      {item.rotating.map((q) => {
        const label = `${q.current ? "This quarter" : "Next quarter"} (Q${q.quarter} ${q.year}${q.yours ? ", your terms" : ""})`;
        const cats = q.categories.join(", ") || "Categories not announced yet";
        const urgent = q.current && !q.activated && q.categories.length > 0;
        return (
          <Row
            key={`${q.year}-${q.quarter}`}
            title={
              <View style={styles.titleRow}>
                <Txt style={styles.flex}>{label}</Txt>
                {urgent ? <Badge label="Activate now" tone="warning" /> : null}
              </View>
            }
            subtitle={
              <View>
                <Txt variant="subheadline">{cats}</Txt>
                <Txt variant="footnote" color="secondaryLabel">
                  {q.activated ? "Activated with the issuer." : "I activated this with the issuer."}
                  {q.activation_deadline ? ` Deadline ${formatDate(q.activation_deadline)}.` : ""}
                </Txt>
              </View>
            }
            accessory={
              <Switch
                value={q.activated}
                disabled={activate.isPending}
                trackColor={{ true: colors.tint }}
                accessibilityLabel={`Activated ${label}: ${cats}`}
                onValueChange={(on) => {
                  haptic.selection();
                  activate.mutate({ year: q.year, quarter: q.quarter, on });
                }}
              />
            }
          />
        );
      })}
      {activate.isError ? <InlineError message={errorMessage(activate.error)} /> : null}
    </Section>
  );
}

function Choice({ item }: { item: WalletCard }) {
  const queryClient = useQueryClient();
  const choose = useMutation({
    mutationFn: (slug: string) =>
      unwrap(
        api.PUT("/api/v1/wallet/cards/{user_card_id}/choice", {
          params: { path: { user_card_id: item.id } },
          body: { category_slug: slug },
        }),
      ),
    onSuccess: () => afterWalletChange(queryClient),
    onError: () => {
      haptic.error();
    },
  });
  const choice = item.choice;
  if (!choice) return null;
  if (choice.change_frequency === "automatic") {
    return (
      <Section title="Your bonus category" kind="content">
        <Txt variant="subheadline">
          Automatic: your top eligible category each billing cycle (
          {choice.options.map((o) => o.name).join(", ")}).
        </Txt>
        <Txt variant="footnote" color="secondaryLabel">
          We work it out from the spending you log on this card each month.
        </Txt>
      </Section>
    );
  }
  return (
    <Section
      title="Your bonus category"
      footer={`Pick the one you chose with the issuer. The issuer lets you change it ${CHANGE_LABEL[choice.change_frequency]}. A change here applies from today.`}
    >
      {choice.options.map((o) => (
        <Row
          key={o.slug}
          title={o.name}
          accessory={choice.selected?.slug === o.slug ? "check" : <View style={styles.check} />}
          disabled={choose.isPending}
          onPress={() => {
            if (choice.selected?.slug !== o.slug) choose.mutate(o.slug);
          }}
        />
      ))}
      {choose.isError ? <InlineError message={errorMessage(choose.error)} /> : null}
    </Section>
  );
}

export function ApplePaySwitch({ item }: { item: WalletCard }) {
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: (on: boolean) =>
      unwrap(
        api.PATCH("/api/v1/wallet/cards/{user_card_id}", {
          params: { path: { user_card_id: item.id } },
          body: { pays_with_apple_pay: on },
        }),
      ),
    onSuccess: () => afterWalletChange(queryClient),
    onError: () => {
      haptic.error();
    },
  });
  if (item.status !== "open" || !item.apple_pay_rules) return null;
  const on = save.isPending ? save.variables : item.pays_with_apple_pay;
  return (
    <Section
      title="Apple Pay"
      footer={
        on
          ? "Some of this card's rates only apply with Apple Pay, and we count them, except on bills like utilities, insurance and rent, where Apple Pay usually isn't possible. Turn this off if you mostly use the physical card or the card number."
          : "We count the rates for the physical card or the card number (no Apple Pay rates)."
      }
    >
      <SwitchRow
        label="I pay with Apple Pay on this card"
        value={on}
        onChange={(next) => {
          if (!save.isPending) save.mutate(next);
        }}
      />
      {save.isError ? <InlineError message={errorMessage(save.error)} /> : null}
    </Section>
  );
}

function EarnRules({ item, onEditTerms }: { item: WalletCard; onEditTerms: () => void }) {
  const terms = useQuery({
    queryKey: termsKey(item.id),
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/wallet/cards/{user_card_id}/terms", {
          params: { path: { user_card_id: item.id } },
        }),
      ),
  });
  const kind = item.card.program.kind;
  const lines = terms.data ? earnLines(terms.data, kind, todayIso(), item.pays_with_apple_pay) : [];
  const footer = `Rewards in ${item.card.program.name}${kind === "cash" ? "" : `, worth about ${item.card.program.default_cpp}¢ a point by default`}.`;
  return (
    <Section
      title="What it earns"
      prominent
      action={<Button title="Change" variant="plain" size="small" onPress={onEditTerms} />}
      footer={footer}
    >
      {terms.isError ? (
        <ErrorState error={terms.error} onRetry={() => void terms.refetch()} />
      ) : !terms.data ? (
        <Loading label="Loading what this card earns" />
      ) : lines.length === 0 ? (
        <Row title="No earning rules on record for this card." />
      ) : (
        lines.map((l) => (
          <Row
            key={l.key}
            leading={<RatePill rate={l.rate} />}
            title={l.what}
            subtitle={
              l.detail || l.applePay || l.yours ? (
                <View style={styles.earnSub}>
                  {l.detail ? (
                    <Txt variant="subheadline" color="secondaryLabel">
                      {l.detail}
                    </Txt>
                  ) : null}
                  {l.applePay || l.yours ? (
                    <View style={styles.badges}>
                      {l.applePay ? <Badge label="Apple Pay" tone="tint" /> : null}
                      {l.yours ? <Badge label="Yours" /> : null}
                    </View>
                  ) : null}
                </View>
              ) : undefined
            }
            accessibilityLabel={`${l.rate} on ${l.what}${l.detail ? `, ${l.detail}` : ""}${l.applePay ? ", with Apple Pay" : ""}${l.yours ? ", your rule" : ""}`}
          />
        ))
      )}
    </Section>
  );
}

function Details({ item, onEdit }: { item: WalletCard; onEdit: () => void }) {
  const household = useIsHousehold();
  return (
    <Section
      title="Details"
      prominent
      action={<Button title="Edit" variant="plain" size="small" onPress={onEdit} />}
    >
      <Row title="Status" detail={STATUS_LABEL[item.status]} />
      <Row title="Opened" detail={formatDate(item.opened_on)} />
      {item.closed_on ? (
        <Row
          title={item.status === "closed" ? "Closed" : "Changed"}
          detail={formatDate(item.closed_on)}
        />
      ) : null}
      <Row title="Nickname" detail={item.nickname ?? "None"} />
      {household ? <Row title="Held by" detail={item.member.name} /> : null}
      <Row title="Counts toward 5/24" detail={item.counts_toward_524 ? "Yes" : "No"} />
      {item.notes ? (
        <Row
          title="Notes"
          subtitle={
            <Txt variant="subheadline" color="secondaryLabel">
              {item.notes}
            </Txt>
          }
        />
      ) : (
        <Row title="Notes" detail="None" />
      )}
    </Section>
  );
}

/** Ask, then remove the card for good (web: RemoveCard). */
export function useRemoveCard(item: WalletCard) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const remove = useMutation({
    mutationFn: () =>
      unwrap(
        api.DELETE("/api/v1/wallet/cards/{user_card_id}", {
          params: { path: { user_card_id: item.id } },
        }),
      ),
    onSuccess: async () => {
      haptic.success();
      if (router.canGoBack()) router.back();
      else router.replace("/cards");
      await afterWalletChange(queryClient);
    },
    onError: () => {
      haptic.error();
    },
  });
  const ask = () => {
    Alert.alert(
      `Remove ${cardTitle(item)}?`,
      item.status === "open"
        ? "Remove it only if you added it by mistake. If you closed it, set the status to Closed instead: its history stays."
        : "Remove it only if you added it by mistake: closed cards keep your past spending scored correctly.",
      [
        { text: "Keep it", style: "cancel" },
        {
          text: "Remove for good",
          style: "destructive",
          onPress: () => {
            remove.mutate();
          },
        },
      ],
    );
  };
  return { ask, remove };
}

export function HubOverview({
  item,
  onEdit,
  onCloseCard,
  onEditTerms,
}: {
  item: WalletCard;
  onEdit: () => void;
  onCloseCard: () => void;
  onEditTerms: () => void;
}) {
  const router = useRouter();
  const { ask, remove } = useRemoveCard(item);
  const open = item.status === "open";
  return (
    <>
      {open ? <Rotating item={item} /> : null}
      {open ? <Choice item={item} /> : null}
      <ApplePaySwitch item={item} />
      <EarnRules item={item} onEditTerms={onEditTerms} />
      <Details item={item} onEdit={onEdit} />
      <Section>
        <Row
          icon={{ ios: "info.circle", android: "info" }}
          title="Full card details"
          subtitle="Fees, credits, transfer partners and issuer rules"
          accessory="chevron"
          onPress={() => {
            router.push(`/card/${item.card.slug}`);
          }}
        />
      </Section>
      <Section
        title="Close or remove"
        footer={
          open
            ? "Closed this card? Close it here: its history stays. Remove it only if you added it by mistake."
            : "Remove it only if you added it by mistake: closed cards keep your past spending scored correctly."
        }
      >
        {open ? <Row title="Close card…" onPress={onCloseCard} /> : null}
        <Row title="Remove card…" destructive onPress={ask} disabled={remove.isPending} />
      </Section>
      {remove.isError ? <InlineError message={errorMessage(remove.error)} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: "row", alignItems: "center", gap: SPACE.sm, flexWrap: "wrap" },
  flex: { flexShrink: 1 },
  check: { width: 16 },
  earnSub: { gap: SPACE.xs },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.xs },
});
