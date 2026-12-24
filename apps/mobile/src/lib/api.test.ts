import { unwrap } from "@rp/api-client";

import { api, setBearerToken, setUnauthorizedHandler } from "@/lib/api";

/**
 * React Native's fetch can hand back response objects that aren't `instanceof Response`.
 * The client's hooks must cope: returning such an object from openapi-fetch's onResponse
 * threw "onResponse: must return new Response()" in Expo Go and blocked every request.
 */
function nativeLikeResponse(status: number, body: unknown) {
  const text = JSON.stringify(body);
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: new Headers({ "Content-Type": "application/json" }),
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(text),
    clone() {
      return nativeLikeResponse(status, body);
    },
  };
}

describe("api client with React Native responses", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
    setBearerToken(null);
    setUnauthorizedHandler(null);
  });

  it("reads a response that isn't instanceof Response", async () => {
    const seen: string[] = [];
    globalThis.fetch = jest.fn((request: Request) => {
      seen.push(request.headers.get("Authorization") ?? "");
      return Promise.resolve(nativeLikeResponse(200, { status: "ok" }));
    }) as unknown as typeof fetch;
    setBearerToken("t0k");
    await expect(unwrap(api.GET("/api/v1/health"))).resolves.toMatchObject({ status: "ok" });
    expect(seen).toEqual(["Bearer t0k"]);
  });

  it("still reports a 401 with a token", async () => {
    const onUnauthorized = jest.fn();
    globalThis.fetch = jest.fn(() =>
      Promise.resolve(nativeLikeResponse(401, { title: "Unauthorized", status: 401 })),
    ) as unknown as typeof fetch;
    setBearerToken("old");
    setUnauthorizedHandler(onUnauthorized);
    await expect(unwrap(api.GET("/api/v1/health"))).rejects.toThrow("Unauthorized");
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });
});
