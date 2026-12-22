/**
 * Typed client for the rewards planner API, shared by web and mobile.
 *
 * Types come ONLY from `./generated/schema` (generated from FastAPI's OpenAPI by
 * `pnpm gen:client`). Never hand-write API types. JSON stays snake_case.
 */
import createClient, { type ClientOptions } from "openapi-fetch";

import type { components, paths } from "./generated/schema";

export type { components, paths };

type Schemas = components["schemas"];
export type HealthResponse = Schemas["HealthResponse"];
export type Attribution = Schemas["Attribution"];
export type AttributionsResponse = Schemas["AttributionsResponse"];
export type DisclaimersResponse = Schemas["DisclaimersResponse"];
export type Problem = Schemas["Problem"];
export type CatalogCard = Schemas["CatalogCard"];
export type CatalogCardsResponse = Schemas["CatalogCardsResponse"];
export type EarnSummary = Schemas["EarnSummary"];
export type CreditSummary = Schemas["CreditSummary"];

export type ApiClient = ReturnType<typeof createClient<paths>>;

export interface ApiClientOptions extends Omit<ClientOptions, "baseUrl"> {
  /** API origin, e.g. "http://localhost:8000" (the /api/v1 prefix is part of each path). */
  baseUrl: string;
}

export function createApiClient({ baseUrl, ...options }: ApiClientOptions): ApiClient {
  return createClient<paths>({ baseUrl: baseUrl.replace(/\/+$/, ""), ...options });
}

/** Narrow an unknown error body to RFC 9457 problem details. */
export function isProblem(value: unknown): value is Problem {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.title === "string" && typeof v.status === "number";
}

/** Error thrown by `unwrap` when the API answers with a problem response. */
export class ApiError extends Error {
  readonly status: number;
  readonly problem: Problem | undefined;

  constructor(status: number, problem: Problem | undefined) {
    super(problem?.detail ?? problem?.title ?? `Request failed with status ${status}`);
    this.name = "ApiError";
    this.status = status;
    this.problem = problem;
  }
}

/**
 * Turn an openapi-fetch result into data-or-throw, for TanStack Query `queryFn`s:
 *   queryFn: () => unwrap(api.GET("/api/v1/health"))
 */
export async function unwrap<T>(
  request: Promise<{ data?: T; error?: unknown; response: Response }>,
): Promise<T> {
  const { data, error, response } = await request;
  if (error !== undefined || !response.ok) {
    throw new ApiError(response.status, isProblem(error) ? error : undefined);
  }
  if (response.status === 204) {
    // No Content (e.g. a delete): nothing to return.
    return undefined as T;
  }
  if (data === undefined) {
    throw new ApiError(response.status, undefined);
  }
  return data;
}
