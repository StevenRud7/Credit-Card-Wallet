"use client";

import { unwrap } from "@rp/api-client";
import { useQuery } from "@tanstack/react-query";

import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { NOT_FINANCIAL_ADVICE, VERIFY_WITH_ISSUER } from "@rp/shared/disclaimers";

/** Full disclaimer texts from the API (single source), with short local fallbacks. */
export function DisclaimersText() {
  const query = useQuery({
    queryKey: ["meta", "disclaimers"],
    queryFn: () => unwrap(api.GET("/api/v1/meta/disclaimers")),
  });
  if (query.isPending) return <Skeleton className="h-24 w-full" />;
  const d = query.data;
  return (
    <div className="flex flex-col gap-4">
      <p>{d?.not_financial_advice ?? NOT_FINANCIAL_ADVICE}</p>
      <p>{d?.verify_with_issuer ?? VERIFY_WITH_ISSUER}</p>
      {d ? <p>{d.data_may_differ}</p> : null}
      {d ? <p>{d.no_affiliation}</p> : null}
    </div>
  );
}
