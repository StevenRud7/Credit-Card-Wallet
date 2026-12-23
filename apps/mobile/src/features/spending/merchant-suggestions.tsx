/**
 * Live catalog suggestions under a merchant field (web: merchant-input.tsx). Typing a
 * name that isn't in the catalog is fine: you then pick the category yourself.
 */
import type { MerchantInfo } from "@/features/spending/lib";
import { useDebouncedValue } from "@/features/plan/use-debounced-value";
import { useMerchantSearch } from "@/features/spending/queries";
import { haptic } from "@/ui/haptics";
import { Row } from "@/ui/list";

export function MerchantSuggestions({
  text,
  onPick,
}: {
  text: string;
  onPick: (m: MerchantInfo) => void;
}) {
  const query = useDebouncedValue(text.trim(), 200);
  const results = useMerchantSearch(query, 5);
  const options = query.length >= 2 ? (results.data ?? []) : [];
  if (options.length === 0) return null;
  return (
    <>
      {options.map((m) => (
        <Row
          key={m.slug}
          icon={{ ios: "storefront", android: "storefront" }}
          title={m.name}
          subtitle={m.default_category.name}
          accessibilityLabel={`${m.name}, ${m.default_category.name}`}
          accessibilityHint="Uses this merchant and its category"
          onPress={() => {
            haptic.selection();
            onPick(m);
          }}
        />
      ))}
    </>
  );
}
