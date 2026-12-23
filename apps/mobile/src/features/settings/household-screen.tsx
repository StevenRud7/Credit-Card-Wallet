/**
 * Household: the people whose cards you track (profiles inside your account, not logins).
 * Tap a member to rename or remove them; add one at the bottom.
 */
import { newCardsText } from "@rp/shared/planner";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";

import { nameError, NAME_MAX, useAddMember, useHousehold } from "@/features/settings/household";
import { Badge } from "@/ui/badge";
import { Field } from "@/ui/field";
import { haptic } from "@/ui/haptics";
import { Row, Section } from "@/ui/list";
import { Screen } from "@/ui/screen";
import { errorMessage, QueryView } from "@/ui/states";

export function HouseholdScreen() {
  const router = useRouter();
  const members = useHousehold();
  const add = useAddMember();
  const [name, setName] = useState("");
  const [touched, setTouched] = useState(false);
  const error = touched ? nameError(name) : null;
  const submit = () => {
    setTouched(true);
    if (nameError(name) !== null) {
      haptic.error();
      return;
    }
    add.mutate(name, {
      onSuccess: () => {
        haptic.success();
        setName("");
        setTouched(false);
      },
      onError: () => {
        haptic.error();
      },
    });
  };
  return (
    <Screen onRefresh={() => members.refetch()}>
      <Stack.Screen options={{ title: "Household" }} />
      <QueryView query={members}>
        {(data) => (
          <Section
            title="Members"
            footer="Each member has their own cards, new-card count and plan. Points pool across members only where the issuer allows it."
          >
            {data.members.map((m) => (
              <Row
                key={m.id}
                title={m.name}
                subtitle={`${m.open_cards} open ${m.open_cards === 1 ? "card" : "cards"} · ${newCardsText(m.new_cards_24)}`}
                detail={m.is_primary ? <Badge label="You" tone="tint" /> : undefined}
                accessory="chevron"
                onPress={() => {
                  router.push({ pathname: "/settings/member/[id]", params: { id: m.id } });
                }}
              />
            ))}
          </Section>
        )}
      </QueryView>
      <Section
        title="Add a member"
        footer={
          add.isError
            ? errorMessage(add.error)
            : "For example a partner. Give them cards from a card's details."
        }
      >
        <Field
          label="Name"
          value={name}
          placeholder="Name"
          maxLength={NAME_MAX}
          autoCapitalize="words"
          returnKeyType="done"
          error={error}
          onChangeText={(text) => {
            setName(text);
          }}
          onSubmitEditing={submit}
        />
        <Row
          title={add.isPending ? "Adding…" : "Add Member"}
          disabled={add.isPending}
          onPress={submit}
        />
      </Section>
    </Screen>
  );
}
