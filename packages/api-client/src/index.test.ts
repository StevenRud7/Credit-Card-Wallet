import { describe, expect, it } from "vitest";

import { ApiError, createApiClient, isProblem, unwrap } from "./index";

const json = (body: unknown, status = 200, type = "application/json") =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": type } });

describe("api client", () => {
  it("calls typed paths against the base URL", async () => {
    const seen: string[] = [];
    const api = createApiClient({
      baseUrl: "http://api.test/",
      fetch: (request: Request) => {
        seen.push(request.url);
        return Promise.resolve(
          json({
            status: "ok",
            version: "0.1.0",
            app_env: "test",
            auth_mode: "dev_local",
            checks: { database: "ok" },
          }),
        );
      },
    });
    const health = await unwrap(api.GET("/api/v1/health"));
    expect(health.status).toBe("ok");
    expect(health.checks.database).toBe("ok");
    expect(seen).toEqual(["http://api.test/api/v1/health"]);
  });

  it("throws ApiError with problem details", async () => {
    const problem = { type: "about:blank", title: "Not Found", status: 404 };
    const api = createApiClient({
      baseUrl: "http://api.test",
      fetch: () => Promise.resolve(json(problem, 404, "application/problem+json")),
    });
    const error = await unwrap(api.GET("/api/v1/meta/disclaimers")).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(404);
    expect((error as ApiError).problem?.title).toBe("Not Found");
  });

  it("treats 204 No Content as success", async () => {
    const api = createApiClient({
      baseUrl: "http://api.test",
      fetch: () => Promise.resolve(new Response(null, { status: 204 })),
    });
    await expect(
      unwrap(
        api.DELETE("/api/v1/wallet/cards/{user_card_id}", {
          params: { path: { user_card_id: "x" } },
        }),
      ),
    ).resolves.toBeUndefined();
  });

  it("recognizes problem bodies", () => {
    expect(isProblem({ title: "x", status: 500 })).toBe(true);
    expect(isProblem({ detail: "x" })).toBe(false);
    expect(isProblem(null)).toBe(false);
  });
});
