"use client";

import { unwrap, type components } from "@rp/api-client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState, type SyntheticEvent } from "react";

import { Field } from "@/components/auth-forms";
import { useHouseholdMembers } from "@/components/member-picker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorBlock, LoadingBlock } from "@/components/ui/status-blocks";
import { api } from "@/lib/api";
import { errorMessage, formText } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import { HOUSEHOLD_KEY, PLANNER_KEY, newCardsText } from "@/lib/planner";
import { expectNoContent } from "@/lib/no-content";

type Member = components["schemas"]["HouseholdMemberOut"];

function useInvalidate() {
  const queryClient = useQueryClient();
  return async () => {
    await queryClient.invalidateQueries({ queryKey: HOUSEHOLD_KEY });
    await queryClient.invalidateQueries({ queryKey: PLANNER_KEY });
    await queryClient.invalidateQueries({ queryKey: ["wallet"] });
  };
}

function AddMember() {
  const invalidate = useInvalidate();
  const add = useMutation({
    mutationFn: (name: string) => unwrap(api.POST("/api/v1/household/members", { body: { name } })),
    onSuccess: invalidate,
  });
  const onSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    add.mutate(formText(new FormData(form), "name"), {
      onSuccess: () => {
        form.reset();
      },
    });
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 className="text-base font-semibold">Add a member</h2>
        </CardTitle>
        <CardDescription>
          A profile inside your account (for example a partner), not a separate login.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Field name="name" label="Name" required maxLength={100} />
          </div>
          <Button type="submit" disabled={add.isPending}>
            {add.isPending ? "Adding…" : "Add member"}
          </Button>
        </form>
        {add.isError ? (
          <p role="alert" className="mt-2 text-sm text-destructive">
            {errorMessage(add.error)}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function MemberItem({ member }: { member: Member }) {
  const invalidate = useInvalidate();
  const [renaming, setRenaming] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const rename = useMutation({
    mutationFn: (name: string) =>
      unwrap(
        api.PATCH("/api/v1/household/members/{member_id}", {
          params: { path: { member_id: member.id } },
          body: { name },
        }),
      ),
    onSuccess: async () => {
      await invalidate();
      setRenaming(false);
    },
  });
  const remove = useMutation({
    mutationFn: () =>
      expectNoContent(
        api.DELETE("/api/v1/household/members/{member_id}", {
          params: { path: { member_id: member.id } },
        }),
      ),
    onSuccess: invalidate,
  });
  const onRename = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    rename.mutate(formText(new FormData(event.currentTarget), "name"));
  };
  const error = rename.error ?? remove.error;
  return (
    <li className="flex flex-col gap-3 rounded-xl bg-card p-4 shadow-xs ring-1 ring-foreground/8">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-lg font-semibold">{member.name}</h3>
        {member.is_primary ? <Badge variant="secondary">You</Badge> : null}
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Open cards</dt>
        <dd>
          {member.open_cards} ({member.total_cards} in all)
        </dd>
        <dt className="text-muted-foreground">New cards</dt>
        <dd>
          {newCardsText(member.new_cards_24)}
          {member.next_drop_on ? (
            <span className="text-muted-foreground">
              {" "}
              · the oldest stops counting on {formatDate(member.next_drop_on)}
            </span>
          ) : null}
        </dd>
      </dl>
      {member.pooling.length > 0 ? (
        <div className="flex flex-col gap-1 text-sm">
          <p className="font-medium">Points across the household</p>
          <ul className="flex flex-col gap-1">
            {member.pooling.map((n) => (
              <li key={n.user_card_id} className="flex items-start gap-2">
                <Badge variant={n.shared ? "secondary" : "outline"}>
                  {n.shared ? "Pools" : "Doesn't pool"}
                </Badge>
                <span>{n.text}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {renaming ? (
        <form onSubmit={onRename} className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Field
              name="name"
              label="New name"
              defaultValue={member.name}
              required
              maxLength={100}
            />
          </div>
          <Button type="submit" size="sm" disabled={rename.isPending}>
            Save
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setRenaming(false);
            }}
          >
            Cancel
          </Button>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Link href={`/planner?member=${member.id}`} className="underline">
            Plan for {member.name}
          </Link>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setRenaming(true);
            }}
          >
            Rename
          </Button>
          {member.is_primary ? null : confirm ? (
            <>
              <Button
                size="sm"
                variant="destructive"
                disabled={remove.isPending}
                onClick={() => {
                  remove.mutate();
                }}
              >
                Remove {member.name}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setConfirm(false);
                }}
              >
                Keep
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setConfirm(true);
              }}
            >
              Remove
            </Button>
          )}
        </div>
      )}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(error)}
        </p>
      ) : null}
    </li>
  );
}

export function HouseholdPanel() {
  const members = useHouseholdMembers();
  if (members.isPending) return <LoadingBlock rows={2} label="Loading your household" />;
  if (members.isError) {
    return (
      <ErrorBlock onRetry={() => void members.refetch()} retrying={members.isFetching}>
        {errorMessage(members.error)}
      </ErrorBlock>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <ul className="grid gap-4 md:grid-cols-2">
        {members.data.members.map((m) => (
          <MemberItem key={m.id} member={m} />
        ))}
      </ul>
      <AddMember />
      <p className="text-sm text-muted-foreground">
        Give a card to a member from its page in{" "}
        <Link href="/wallet" className="underline">
          My cards
        </Link>{" "}
        (Details, then Edit). A member with cards, spending or bills can&apos;t be removed until
        those move.
      </p>
    </div>
  );
}
