/** Household members (/household/members), with the web's invalidation and validation. */
import { unwrap, type components } from "@rp/api-client";
import { HOUSEHOLD_KEY, PLANNER_KEY } from "@rp/shared/planner";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/api";

export type Member = components["schemas"]["HouseholdMemberOut"];

/** The API's rule (1 to 100 characters after trimming). */
export const NAME_MAX = 100;

export function nameError(name: string): string | null {
  const t = name.trim();
  if (t === "") return "Enter a name.";
  if (t.length > NAME_MAX) return `At most ${NAME_MAX} characters.`;
  return null;
}

export function useHousehold() {
  return useQuery({
    queryKey: HOUSEHOLD_KEY,
    queryFn: () => unwrap(api.GET("/api/v1/household/members")),
  });
}

function useInvalidate() {
  const queryClient = useQueryClient();
  return async () => {
    await queryClient.invalidateQueries({ queryKey: HOUSEHOLD_KEY });
    await queryClient.invalidateQueries({ queryKey: PLANNER_KEY });
    await queryClient.invalidateQueries({ queryKey: ["wallet"] });
  };
}

export function useAddMember() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (name: string) =>
      unwrap(api.POST("/api/v1/household/members", { body: { name: name.trim() } })),
    onSuccess: invalidate,
  });
}

export function useRenameMember(id: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (name: string) =>
      unwrap(
        api.PATCH("/api/v1/household/members/{member_id}", {
          params: { path: { member_id: id } },
          body: { name: name.trim() },
        }),
      ),
    onSuccess: invalidate,
  });
}

export function useRemoveMember(id: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: () =>
      unwrap(
        api.DELETE("/api/v1/household/members/{member_id}", {
          params: { path: { member_id: id } },
        }),
      ),
    onSuccess: invalidate,
  });
}
