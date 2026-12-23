/**
 * Point values: your cents-per-point for each program (empty = our default). Same rules as
 * the web's Point values tab (@rp/shared/settings): Save sends only what changed, and is
 * enabled only when something changed and every value is valid.
 */
import { unwrap, type components } from "@rp/api-client";
import { changedOverrides, cppError } from "@rp/shared/settings";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { useState } from "react";

import { api } from "@/lib/api";
import { TX_KEY, VALUATIONS_KEY } from "@/lib/keys";
import { Field } from "@/ui/field";
import { haptic } from "@/ui/haptics";
import { Row, Section } from "@/ui/list";
import { Screen } from "@/ui/screen";
import { errorMessage, QueryView } from "@/ui/states";
import { Txt } from "@/ui/text";

type Valuation = components["schemas"]["ProgramValuation"];

function sourceText(v: Valuation): string {
  return `Our default: ${v.default_cpp}¢${v.default_source ? ` (${v.default_source})` : ""}`;
}

export function PointsScreen() {
  const queryClient = useQueryClient();
  const values = useQuery({
    queryKey: VALUATIONS_KEY,
    queryFn: () => unwrap(api.GET("/api/v1/me/valuations")),
  });
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (overrides: Record<string, string | null>) =>
      unwrap(api.PUT("/api/v1/me/valuations", { body: { overrides } })),
    onSuccess: async (data) => {
      haptic.success();
      queryClient.setQueryData(VALUATIONS_KEY, data);
      setDrafts({});
      // Every reward value depends on these.
      await queryClient.invalidateQueries({ queryKey: TX_KEY });
    },
    onError: () => {
      haptic.error();
    },
  });
  const editable = (values.data?.programs ?? []).filter((p) => p.kind !== "cash");
  const draftFor = (v: Valuation) => drafts[v.slug] ?? v.override_cpp ?? "";
  const changes = changedOverrides(editable, drafts);
  const invalid = editable.some((v) => cppError(draftFor(v)) !== null);
  const canSave = !save.isPending && !invalid && Object.keys(changes).length > 0;
  const overridden = editable.filter((v) => v.override_cpp !== null);

  return (
    <Screen disclaimer>
      <Stack.Screen options={{ title: "Point Values" }} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          variant="done"
          disabled={!canSave}
          accessibilityLabel="Save point values"
          onPress={() => {
            save.mutate(changes);
          }}
        >
          Save
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <QueryView query={values}>
        {() => (
          <>
            <Section
              title="Cents per point"
              footer="Used for every reward value. An empty value uses our default, shown in grey (the median of The Points Guy, Upgraded Points and Frequent Miler). Cash back is always 1¢."
            >
              {editable.map((v) => {
                const draft = draftFor(v);
                return (
                  <Field
                    key={v.slug}
                    label={v.name}
                    value={draft}
                    placeholder={v.default_cpp}
                    keyboardType="decimal-pad"
                    returnKeyType="done"
                    error={cppError(draft)}
                    accessibilityHint={sourceText(v)}
                    onChangeText={(text) => {
                      setDrafts((d) => ({ ...d, [v.slug]: text }));
                    }}
                  />
                );
              })}
            </Section>
            {overridden.length > 0 ? (
              <Section
                footer={save.isError ? `Couldn't save: ${errorMessage(save.error)}` : undefined}
              >
                <Row
                  title="Reset All to Defaults"
                  destructive
                  disabled={save.isPending}
                  onPress={() => {
                    save.mutate(Object.fromEntries(overridden.map((v) => [v.slug, null])));
                  }}
                />
              </Section>
            ) : save.isError ? (
              <Txt variant="footnote" color="destructive">
                {`Couldn't save: ${errorMessage(save.error)}`}
              </Txt>
            ) : null}
          </>
        )}
      </QueryView>
    </Screen>
  );
}
