"use client";

import { unwrap } from "@rp/api-client";
import { useQuery } from "@tanstack/react-query";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { api, API_URL } from "@/lib/api";

export function HealthStatus() {
  const health = useQuery({
    queryKey: ["health"],
    queryFn: () => unwrap(api.GET("/api/v1/health")),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>API status</CardTitle>
        <CardDescription>{API_URL}</CardDescription>
      </CardHeader>
      <CardContent aria-live="polite">
        {health.isPending ? (
          <Skeleton className="h-6 w-40" />
        ) : health.isError ? (
          <p className="text-sm text-destructive">
            Can&apos;t reach the API. Is it running? (<code>pnpm dev</code>)
          </p>
        ) : (
          <div className="flex flex-col gap-3 text-sm">
            <div className="flex items-center gap-2">
              <Badge variant={health.data.status === "ok" ? "default" : "destructive"}>
                {health.data.status}
              </Badge>
              <span className="text-muted-foreground">
                v{health.data.version} · {health.data.app_env} · auth: {health.data.auth_mode}
              </span>
            </div>
            <ul className="flex flex-wrap gap-2">
              {Object.entries(health.data.checks).map(([name, status]) => (
                <li key={name}>
                  <Badge variant={status === "ok" ? "secondary" : "destructive"}>
                    {name}: {status}
                  </Badge>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
