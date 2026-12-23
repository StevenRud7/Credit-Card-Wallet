/**
 * Planner settings, in a sheet (the web's "Your planning settings"): score range, a loan
 * coming up and its pause, at most new cards a year, and days between applications.
 * Cancel on the leading edge, Save on the trailing edge (disabled until valid and changed).
 */
import { unwrap, type components } from "@rp/api-client";
import { todayIso } from "@rp/shared/format";
import {
  LOAN_TYPES,
  PLANNER_KEY,
  SCORE_RANGES,
  draftFromProfile,
  profileBody,
  type LoanType,
  type PlannerProfile,
  type ProfileDraft,
  type ScoreRange,
} from "@rp/shared/planner";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";

import { DateRow, OptionRow, type Option } from "@/features/plan/controls";
import { dismiss, memberQuery, profileKey } from "@/features/plan/data";
import { addMonths, pauseTitle } from "@/features/plan/logic";
import { api } from "@/lib/api";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { haptic } from "@/ui/haptics";
import { Section } from "@/ui/list";
import { Screen } from "@/ui/screen";
import { ErrorState, Loading, errorMessage } from "@/ui/states";
import { Txt } from "@/ui/text";
import { SPACE } from "@/ui/theme";

type ProfileIn = components["schemas"]["PlannerProfileIn"];

/** Presented as a form sheet by the tab stack layout. */
const SHEET = { title: "Planner settings" };

const LOANS: Option<LoanType | "">[] = [{ value: "", label: "None" }, ...LOAN_TYPES];

function Toolbar({
  onCancel,
  onSave,
  canSave,
}: {
  onCancel: () => void;
  onSave?: () => void;
  canSave: boolean;
}) {
  return (
    <>
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button accessibilityLabel="Cancel" onPress={onCancel}>
          Cancel
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          variant="done"
          accessibilityLabel="Save"
          disabled={!canSave}
          onPress={onSave}
        >
          Save
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
    </>
  );
}

function ProfileForm({ memberId, profile }: { memberId: string; profile: PlannerProfile }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [initial] = useState(() => draftFromProfile(profile));
  const [draft, setDraft] = useState<ProfileDraft>(initial);
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const result = profileBody(draft);
  const save = useMutation({
    mutationFn: (body: ProfileIn) =>
      unwrap(
        api.PUT("/api/v1/planner/profile", { params: { query: memberQuery(memberId) }, body }),
      ),
    onSuccess: () => {
      haptic.success();
      void queryClient.invalidateQueries({ queryKey: PLANNER_KEY });
      dismiss(router);
    },
    onError: () => {
      haptic.error();
    },
  });
  const canSave = dirty && result.ok && !save.isPending;
  const set = <K extends keyof ProfileDraft>(key: K, value: ProfileDraft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
  };
  const submit = () => {
    if (result.ok) save.mutate(result.body);
  };
  const cancel = () => {
    if (!dirty) {
      dismiss(router);
      return;
    }
    Alert.alert("Discard your changes?", undefined, [
      { text: "Keep editing", style: "cancel" },
      {
        text: "Discard",
        style: "destructive",
        onPress: () => {
          dismiss(router);
        },
      },
    ]);
  };
  const problem = dirty && !result.ok ? result.error : null;
  // Unsaved changes: swiping the sheet down is off, so Cancel can ask first.
  const options = useMemo(() => ({ ...SHEET, gestureEnabled: !dirty }), [dirty]);

  return (
    <>
      <Stack.Screen options={options} />
      <Toolbar onCancel={cancel} onSave={submit} canSave={canSave} />
      <Screen>
        <Txt variant="subheadline" color="secondaryLabel" style={styles.intro}>
          The plan uses these to pick when to apply. Saving replans right away.
        </Txt>
        <Section
          title="Credit"
          footer="A score range is enough; we never ask for your exact score."
        >
          <OptionRow<ScoreRange>
            label="Score range"
            options={SCORE_RANGES}
            value={draft.scoreRange}
            onChange={(v) => {
              set("scoreRange", v);
            }}
          />
        </Section>

        <Section
          title="A loan coming up"
          footer={
            draft.loanType
              ? `New cards pause for this many months before the loan (“${pauseTitle(draft.loanType)}”), so new accounts don't weigh on the application.`
              : "A big loan coming up pauses new cards before it (“Before your mortgage”)."
          }
        >
          <OptionRow<LoanType | "">
            label="Upcoming loan"
            options={LOANS}
            value={draft.loanType}
            onChange={(v) => {
              setDraft((d) => ({
                ...d,
                loanType: v,
                // Both or neither: a loan needs a date; no loan clears it.
                loanDate: v === "" ? "" : d.loanDate || addMonths(todayIso(), 6),
              }));
            }}
          />
          {draft.loanType ? (
            <DateRow
              label="Loan date"
              value={draft.loanDate || todayIso()}
              min={todayIso()}
              onChange={(v) => {
                set("loanDate", v);
              }}
            />
          ) : null}
          {draft.loanType ? (
            <Field
              label="Pause (months)"
              value={draft.pauseMonths}
              onChangeText={(v) => {
                set("pauseMonths", v);
              }}
              keyboardType="number-pad"
              maxLength={2}
              accessibilityHint="Months with no new cards before the loan, 0 to 24"
            />
          ) : null}
        </Section>

        <Section
          title="Pace"
          footer="The plan keeps applications this far apart and stops at your yearly limit."
        >
          <Field
            label="New cards a year"
            value={draft.maxPerYear}
            onChangeText={(v) => {
              set("maxPerYear", v);
            }}
            keyboardType="number-pad"
            maxLength={2}
            placeholder="At most"
          />
          <Field
            label="Days between"
            value={draft.spacingDays}
            onChangeText={(v) => {
              set("spacingDays", v);
            }}
            keyboardType="number-pad"
            maxLength={3}
            accessibilityHint="Days between applications, 0 to 365"
          />
        </Section>

        {problem !== null || save.isError ? (
          <Txt
            variant="footnote"
            color="destructive"
            accessibilityRole="alert"
            style={styles.intro}
          >
            {problem ?? errorMessage(save.error)}
          </Txt>
        ) : null}
        <View style={styles.save}>
          <Button
            title="Save and replan"
            block
            size="large"
            disabled={!canSave}
            loading={save.isPending}
            onPress={submit}
          />
        </View>
      </Screen>
    </>
  );
}

export function PlannerSettingsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ member?: string }>();
  const memberId = typeof params.member === "string" ? params.member : "";
  const profile = useQuery({
    queryKey: profileKey(memberId),
    queryFn: () =>
      unwrap(api.GET("/api/v1/planner/profile", { params: { query: memberQuery(memberId) } })),
  });
  if (profile.isPending || profile.isError) {
    return (
      <>
        <Stack.Screen options={SHEET} />
        <Toolbar
          onCancel={() => {
            dismiss(router);
          }}
          canSave={false}
        />
        <Screen>
          {profile.isPending ? (
            <Loading label="Loading your settings" />
          ) : (
            <ErrorState error={profile.error} onRetry={() => void profile.refetch()} />
          )}
        </Screen>
      </>
    );
  }
  // Remount (fresh values) when the saved profile changes.
  return (
    <ProfileForm key={JSON.stringify(profile.data)} memberId={memberId} profile={profile.data} />
  );
}

const styles = StyleSheet.create({
  intro: { paddingHorizontal: SPACE.lg },
  save: { marginTop: -SPACE.sm },
});
