"use client";

import { unwrap } from "@rp/api-client";
import { useQuery } from "@tanstack/react-query";

import { SELECT_CLASS } from "@/components/spending-form";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { HOUSEHOLD_KEY } from "@rp/shared/planner";

export function useHouseholdMembers() {
  return useQuery({
    queryKey: HOUSEHOLD_KEY,
    queryFn: () => unwrap(api.GET("/api/v1/household/members")),
  });
}

/**
 * Pick a household member. Hidden when the household has only one member, unless
 * `always` is set. An empty value means "your primary member".
 */
export function MemberPicker({
  id,
  label = "Household member",
  value,
  onChange,
  always = false,
}: {
  id: string;
  label?: string;
  value: string;
  onChange: (memberId: string) => void;
  always?: boolean;
}) {
  const members = useHouseholdMembers().data?.members ?? [];
  if (members.length <= 1 && !always) return null;
  const primary = members.find((m) => m.is_primary);
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <select
        id={id}
        className={SELECT_CLASS}
        value={value !== "" ? value : (primary?.id ?? "")}
        onChange={(e) => {
          onChange(e.target.value);
        }}
      >
        {members.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
            {m.is_primary ? " (you)" : ""}
          </option>
        ))}
      </select>
    </div>
  );
}
