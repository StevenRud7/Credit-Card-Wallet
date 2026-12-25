import { NOT_FINANCIAL_ADVICE, VERIFY_WITH_ISSUER } from "@rp/shared/disclaimers";
import { formatDate } from "@rp/shared/format";
import { StyleSheet, View } from "react-native";

import { Icon } from "@/ui/icon";
import { Txt } from "@/ui/text";
import { RADIUS, SPACE, useTheme } from "@/ui/theme";

/** The required disclaimers (brief ground rule 5), quiet and always present. */
export function Disclaimer({ issuer = false }: { issuer?: boolean }) {
  return (
    <Txt variant="caption1" color="secondaryLabel" center>
      {NOT_FINANCIAL_ADVICE}
      {issuer ? ` ${VERIFY_WITH_ISSUER}` : ""}
    </Txt>
  );
}

/** "Last verified" on every card (ground rule 5). */
export function LastVerified({ date }: { date: string | null | undefined }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.badge, { backgroundColor: colors.fill }]}>
      <Icon
        name={{ ios: "checkmark.seal.fill", android: "verified" }}
        size={12}
        color={colors.secondaryLabel}
      />
      <Txt variant="caption1" color="secondaryLabel" weight="500" style={styles.text}>
        {date ? `Last verified ${formatDate(date)}` : "Not verified yet"}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.xs,
    alignSelf: "flex-start",
    // Never wider than its container: in a narrow tile the text wraps inside the capsule.
    maxWidth: "100%",
    flexShrink: 1,
    paddingHorizontal: SPACE.sm,
    paddingVertical: 3,
    borderRadius: RADIUS.capsule,
  },
  text: { flexShrink: 1 },
});
