"use client";

import { ApiError, unwrap, type components } from "@rp/api-client";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";

import { api } from "@/lib/api";

export type Me = components["schemas"]["MeResponse"];

export const ME_QUERY_KEY = ["me"] as const;

/** "dev_local" or "accounts", from /health (shared with the dashboard's health card). */
export function useAuthMode() {
  const health = useQuery({
    queryKey: ["health"],
    queryFn: () => unwrap(api.GET("/api/v1/health")),
  });
  return health.data?.auth_mode;
}

/** The signed-in user, or null when signed out (accounts mode). */
export function useMe() {
  return useQuery({
    queryKey: ME_QUERY_KEY,
    queryFn: async (): Promise<Me | null> => {
      try {
        return await unwrap(api.GET("/api/v1/me"));
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
  });
}

/** Problem detail from an API error, or a generic message. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 429) return "Too many attempts. Wait a few minutes and try again.";
    return error.problem?.detail ?? error.message;
  }
  return "Something went wrong. Try again.";
}

// ---- Form schemas (mirror the API's rules; the API stays the source of truth) ----

export const MIN_PASSWORD = 12;

const email = z.email("Enter a valid email address.").max(254);
const password = z
  .string()
  .min(MIN_PASSWORD, `Use at least ${MIN_PASSWORD} characters.`)
  .max(256, "Use at most 256 characters.");

export const loginSchema = z.object({
  email,
  password: z.string().min(1, "Enter your password."),
});

export const registerSchema = z
  .object({
    display_name: z.string().trim().min(1, "Enter a name.").max(100),
    email,
    password,
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, {
    error: "Passwords don't match.",
    path: ["confirm"],
  });

export const forgotSchema = z.object({ email });

export const resetSchema = z
  .object({ password, confirm: z.string() })
  .refine((v) => v.password === v.confirm, {
    error: "Passwords don't match.",
    path: ["confirm"],
  });

/** A text field from FormData ("" when missing or a file). */
export function formText(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

export type FieldErrors = Partial<Record<string, string>>;

/** Validate FormData against a schema: the parsed value, or per-field messages. */
export function parseForm<T>(
  schema: z.ZodType<T>,
  form: FormData,
): { data: T; errors?: undefined } | { data?: undefined; errors: FieldErrors } {
  const result = schema.safeParse(Object.fromEntries(form.entries()));
  if (result.success) return { data: result.data };
  const errors: FieldErrors = {};
  for (const issue of result.error.issues) {
    const key = String(issue.path[0] ?? "form");
    errors[key] ??= issue.message;
  }
  return { errors };
}
