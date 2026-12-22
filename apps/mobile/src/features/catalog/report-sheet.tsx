/**
 * "Report outdated or incorrect data" for a card (web: ReportDataButton). Reports go to the
 * moderation queue as plain text; card or account numbers are refused before sending.
 */
import { unwrap } from "@rp/api-client";
import {
  dataReportSchema,
  FIELD_MAX,
  MESSAGE_MAX,
  orNull,
  SUGGESTED_MAX,
  URL_MAX,
} from "@rp/shared/reports";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { FormSheet, InlineError } from "@/features/cards/form";
import { api } from "@/lib/api";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { haptic } from "@/ui/haptics";
import { Icon } from "@/ui/icon";
import { Section } from "@/ui/list";
import { errorMessage } from "@/ui/states";
import { Txt } from "@/ui/text";
import { SPACE, useTheme } from "@/ui/theme";

interface Values {
  field: string;
  message: string;
  suggested_value: string;
  source_url: string;
}
type Errors = Partial<Record<keyof Values, string>>;

const EMPTY: Values = { field: "", message: "", suggested_value: "", source_url: "" };

export function ReportSheet({
  slug,
  name,
  onClose,
}: {
  slug: string;
  name: string;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const [values, setValues] = useState(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const send = useMutation({
    mutationFn: (body: Values) =>
      unwrap(
        api.POST("/api/v1/reports/data", {
          body: {
            entity_type: "card",
            entity_slug: slug,
            field: orNull(body.field),
            message: body.message,
            suggested_value: orNull(body.suggested_value),
            source_url: orNull(body.source_url),
          },
        }),
      ),
    onSuccess: () => {
      haptic.success();
    },
    onError: () => {
      haptic.error();
    },
  });
  const set = (key: keyof Values) => (text: string) => {
    setValues((v) => ({ ...v, [key]: text }));
  };
  const submit = () => {
    const parsed = dataReportSchema.safeParse(values);
    if (!parsed.success) {
      const next: Errors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (typeof key === "string" && !(key in next)) next[key as keyof Values] = issue.message;
      }
      setErrors(next);
      haptic.error();
      return;
    }
    setErrors({});
    send.mutate(parsed.data);
  };

  if (send.isSuccess) {
    return (
      <FormSheet visible title="Report sent" onClose={onClose}>
        <View style={styles.done}>
          <Icon
            name={{ ios: "checkmark.circle.fill", android: "check_circle" }}
            size={48}
            color={colors.success}
          />
          <Txt variant="title3" center>
            Thanks
          </Txt>
          <Txt variant="subheadline" color="secondaryLabel" center accessibilityRole="alert">
            We&apos;ll check it against the issuer&apos;s terms.
          </Txt>
          <Button title="Done" variant="tinted" onPress={onClose} />
        </View>
      </FormSheet>
    );
  }
  return (
    <FormSheet
      visible
      title="Report a problem"
      saveLabel="Send report"
      onClose={onClose}
      dirty={JSON.stringify(values) !== JSON.stringify(EMPTY)}
      canSave={values.message.trim() !== ""}
      saving={send.isPending}
      onSave={submit}
    >
      <Txt variant="subheadline" color="secondaryLabel">
        About {name}. Please don&apos;t include card numbers or personal details.
      </Txt>
      <Section>
        <Field
          label="What looks wrong?"
          stacked
          placeholder="Optional, e.g. annual fee, dining rate"
          value={values.field}
          maxLength={FIELD_MAX}
          error={errors.field}
          onChangeText={set("field")}
        />
        <Field
          label="Details"
          stacked
          multiline
          value={values.message}
          maxLength={MESSAGE_MAX}
          error={errors.message}
          style={styles.message}
          onChangeText={set("message")}
        />
        <Field
          label="What it should be"
          stacked
          placeholder="Optional"
          value={values.suggested_value}
          maxLength={SUGGESTED_MAX}
          error={errors.suggested_value}
          onChangeText={set("suggested_value")}
        />
        <Field
          label="Where you saw it"
          stacked
          placeholder="Optional link, https://"
          value={values.source_url}
          maxLength={URL_MAX}
          keyboardType="url"
          inputMode="url"
          autoCapitalize="none"
          autoCorrect={false}
          error={errors.source_url}
          onChangeText={set("source_url")}
        />
      </Section>
      {send.isError ? <InlineError message={errorMessage(send.error)} /> : null}
      <Button
        title={send.isPending ? "Sending…" : "Send report"}
        block
        size="large"
        loading={send.isPending}
        disabled={values.message.trim() === ""}
        onPress={submit}
      />
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  message: { minHeight: 88, textAlignVertical: "top" },
  done: { alignItems: "center", gap: SPACE.md, paddingTop: SPACE.section },
});
