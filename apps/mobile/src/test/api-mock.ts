/**
 * Stub the API client for screen tests: map "METHOD /path" (the OpenAPI path template) to a
 * response body, or a function of the request options. Unmatched calls fail loudly with 501.
 *
 *   mockApi({ "GET /api/v1/wallet/cards": { cards: [] } });
 */
import { api } from "@/lib/api";

/** A response body, or a function of the request options that returns one. */
type Handler = unknown;
export type Routes = Record<string, Handler>;

export interface ApiCall {
  method: string;
  path: string;
  options: unknown;
}

export function mockApi(routes: Routes): ApiCall[] {
  const calls: ApiCall[] = [];
  const make = (method: string) =>
    ((path: string, options?: unknown) => Promise.resolve(respond(method, path, options))) as never;
  const respond = (method: string, path: string, options: unknown) => {
    calls.push({ method, path, options });
    const key = `${method} ${path}`;
    if (!(key in routes)) {
      return {
        error: { title: `No mock for ${key}`, status: 501 },
        response: new Response(null, { status: 501 }),
      };
    }
    const handler = routes[key];
    const data =
      typeof handler === "function" ? (handler as (o: unknown) => unknown)(options) : handler;
    if (data instanceof Response)
      return { error: { title: "error", status: data.status }, response: data };
    return { data, response: new Response(null, { status: 200 }) };
  };
  jest.spyOn(api, "GET").mockImplementation(make("GET"));
  jest.spyOn(api, "POST").mockImplementation(make("POST"));
  jest.spyOn(api, "PUT").mockImplementation(make("PUT"));
  jest.spyOn(api, "PATCH").mockImplementation(make("PATCH"));
  jest.spyOn(api, "DELETE").mockImplementation(make("DELETE"));
  return calls;
}
