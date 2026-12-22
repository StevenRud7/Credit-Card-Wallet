/** Find a catalog card by name or issuer: a search field and up to 6 matches. */
import type { CatalogCard } from "@rp/api-client";
import { feeText } from "@rp/shared/card-format";
import { searchCards } from "@rp/shared/next-card";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { CardArt } from "@/components/card-art";
import { SearchField } from "@/features/plan/controls";
import { haptic } from "@/ui/haptics";
import { Row } from "@/ui/list";
import { Txt } from "@/ui/text";
import { SPACE } from "@/ui/theme";

export function CardThumb({
  card,
}: {
  card: Pick<CatalogCard, "name" | "issuer" | "network" | "color" | "annual_fee_cents">;
}) {
  return (
    <View style={styles.thumb}>
      <CardArt
        size="sm"
        name={card.name}
        issuer={card.issuer}
        network={card.network}
        color={card.color}
        annualFeeCents={card.annual_fee_cents}
      />
    </View>
  );
}

export function CardSearch({
  cards,
  onPick,
  exclude = [],
  label = "Search cards",
  placeholder = "Search by card or issuer",
  onTextChange,
}: {
  cards: readonly CatalogCard[];
  onPick: (card: CatalogCard) => void;
  exclude?: readonly string[];
  label?: string;
  placeholder?: string;
  /** Also report what's typed (the application sheet keeps it as a card name). */
  onTextChange?: (text: string) => void;
}) {
  const [text, setText] = useState("");
  const skip = new Set(exclude);
  const matches = searchCards(
    cards.filter((c) => !skip.has(c.slug)),
    text,
    6,
  );
  return (
    <View style={styles.wrap}>
      <View style={styles.field}>
        <SearchField
          label={label}
          placeholder={placeholder}
          value={text}
          onChange={(next) => {
            setText(next);
            onTextChange?.(next);
          }}
        />
      </View>
      {text.trim() !== "" && matches.length === 0 ? (
        <Txt variant="footnote" color="secondaryLabel" style={styles.none}>
          No catalog card matches “{text.trim()}”.
        </Txt>
      ) : null}
      {matches.map((card) => (
        <Row
          key={card.slug}
          leading={<CardThumb card={card} />}
          title={<Txt>{card.name}</Txt>}
          subtitle={`${card.issuer} · ${feeText(card.annual_fee_cents)} a year`}
          accessory={null}
          accessibilityLabel={`${card.name}, ${card.issuer}, annual fee ${feeText(card.annual_fee_cents)}`}
          accessibilityHint="Chooses this card"
          onPress={() => {
            haptic.selection();
            setText("");
            onTextChange?.("");
            onPick(card);
          }}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingVertical: SPACE.sm },
  field: { paddingHorizontal: SPACE.md, paddingBottom: SPACE.xs },
  none: { paddingHorizontal: SPACE.lg, paddingVertical: SPACE.sm },
  thumb: { width: 48 },
});
