/**
 * One household member: rename (Save in the toolbar, enabled once the name changed and is
 * valid) or remove (destructive, with a confirmation). You (the primary member) can't be
 * removed; a member with cards, spending or bills can't be removed until those move.
 */
import { formatDate } from "@rp/shared/format";
import { newCardsText } from "@rp/shared/planner";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Alert } from "react-native";

import {
  nameError,
  NAME_MAX,
  useHousehold,
  useRemoveMember,
  useRenameMember,
  type Member,
} from "@/features/settings/household";
import { Badge } from "@/ui/badge";
import { Field } from "@/ui/field";
import { haptic } from "@/ui/haptics";
import { Row, Section } from "@/ui/list";
import { Screen } from "@/ui/screen";
import { EmptyState, errorMessage, QueryView } from "@/ui/states";

function MemberForm({ member }: { member: Member }) {
  const router = useRouter();
  const [name, setName] = useState(member.name);
  const rename = useRenameMember(member.id);
  const remove = useRemoveMember(member.id);
  const error = nameError(name);
  const changed = name.trim() !== member.name;
  const failure = rename.error ?? remove.error;
  return (
    <>
      <Stack.Screen options={{ title: member.name }} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          variant="done"
          accessibilityLabel="Save name"
          disabled={!changed || error !== null || rename.isPending}
          onPress={() => {
            rename.mutate(name, {
              onSuccess: () => {
                haptic.success();
              },
              onError: () => {
                haptic.error();
              },
            });
          }}
        >
          Save
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Section footer={failure ? errorMessage(failure) : undefined}>
        <Field
          label="Name"
          value={name}
          maxLength={NAME_MAX}
          autoCapitalize="words"
          error={changed ? error : null}
          onChangeText={setName}
        />
      </Section>
      <Section title="Cards">
        <Row title="Open cards" detail={`${member.open_cards} (${member.total_cards} in all)`} />
        <Row
          title="New cards"
          subtitle={
            member.next_drop_on
              ? `The oldest stops counting on ${formatDate(member.next_drop_on)}`
              : undefined
          }
          detail={newCardsText(member.new_cards_24)}
        />
      </Section>
      {member.pooling.length > 0 ? (
        <Section title="Points across the household">
          {member.pooling.map((n) => (
            <Row
              key={n.user_card_id}
              title={n.text}
              detail={
                <Badge
                  label={n.shared ? "Pools" : "Doesn't pool"}
                  tone={n.shared ? "success" : "neutral"}
                />
              }
            />
          ))}
        </Section>
      ) : null}
      {member.is_primary ? null : (
        <Section footer="A member with cards, spending or bills can't be removed until those move to someone else.">
          <Row
            title={remove.isPending ? "Removing…" : `Remove ${member.name}`}
            destructive
            disabled={remove.isPending}
            onPress={() => {
              Alert.alert(
                `Remove ${member.name}?`,
                "They'll be removed from your household. This can't be undone.",
                [
                  { text: "Cancel", style: "cancel" },
                  {
                    text: "Remove",
                    style: "destructive",
                    onPress: () => {
                      remove.mutate(undefined, {
                        onSuccess: () => {
                          haptic.success();
                          router.back();
                        },
                        onError: () => {
                          haptic.error();
                        },
                      });
                    },
                  },
                ],
              );
            }}
          />
        </Section>
      )}
    </>
  );
}

export function MemberScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const members = useHousehold();
  return (
    <Screen>
      <QueryView query={members}>
        {(data) => {
          const member = data.members.find((m) => m.id === id);
          return member ? (
            <MemberForm key={member.id} member={member} />
          ) : (
            <EmptyState
              icon={{ ios: "person.crop.circle.badge.questionmark", android: "person_off" }}
              title="Member not found"
              message="They may have been removed."
            />
          );
        }}
      </QueryView>
    </Screen>
  );
}
