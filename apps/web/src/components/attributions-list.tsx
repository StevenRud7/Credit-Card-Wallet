"use client";

import { unwrap } from "@rp/api-client";
import { useQuery } from "@tanstack/react-query";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";

export function AttributionsList() {
  const query = useQuery({
    queryKey: ["meta", "attributions"],
    queryFn: () => unwrap(api.GET("/api/v1/meta/attributions")),
  });

  if (query.isPending) return <Skeleton className="h-32 w-full" />;
  if (query.isError) {
    return (
      <p className="text-sm text-destructive">Couldn&apos;t load data sources. Try again later.</p>
    );
  }

  const { attributions, disclaimer } = query.data;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{disclaimer}</p>
      {attributions.length === 0 ? (
        <p className="text-sm">No third-party data sources are in use yet.</p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {attributions.map((a) => (
            <li key={a.slug}>
              <Card>
                <CardHeader>
                  <CardTitle className="flex flex-wrap items-center gap-2">
                    <a href={a.repo_url} rel="noopener noreferrer" className="underline">
                      {a.upstream_name}
                    </a>
                    {a.modified ? <Badge variant="secondary">Modified</Badge> : null}
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-1 text-sm">
                  <p>
                    License:{" "}
                    {a.license_url ? (
                      <a href={a.license_url} rel="noopener noreferrer" className="underline">
                        {a.license}
                      </a>
                    ) : (
                      a.license
                    )}
                  </p>
                  {a.copyright_holder ? <p>© {a.copyright_holder}</p> : null}
                  <p>Used for: {a.what_was_used}</p>
                  {a.commit_sha ? (
                    <p className="text-muted-foreground">
                      Version: <code>{a.commit_sha.slice(0, 12)}</code>
                    </p>
                  ) : null}
                  {a.notes ? <p className="text-muted-foreground">{a.notes}</p> : null}
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
