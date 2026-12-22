"use client";

import { ApiError, unwrap } from "@rp/api-client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type SyntheticEvent,
  type ReactNode,
} from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import {
  errorMessage,
  formText,
  forgotSchema,
  loginSchema,
  ME_QUERY_KEY,
  MIN_PASSWORD,
  parseForm,
  registerSchema,
  resetSchema,
  useAuthMode,
  type FieldErrors,
} from "@/lib/auth";
import { isRecoveryCode, isTotpCode, normalizeCode } from "@rp/shared/mfa";

export function Field({
  name,
  label,
  error,
  hint,
  ...props
}: { name: string; label: string; error?: string; hint?: string } & ComponentProps<"input">) {
  const id = `field-${name}`;
  const describedBy = [error ? `${id}-error` : null, hint ? `${id}-hint` : null]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        name={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        {...props}
      />
      {hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function FormCard({
  title,
  description,
  children,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card className="mx-auto w-full max-w-md">
      <CardHeader>
        <CardTitle>
          <h1 className="text-xl font-semibold">{title}</h1>
        </CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function Notice({ tone = "info", children }: { tone?: "info" | "error"; children: ReactNode }) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={tone === "error" ? "text-sm text-destructive" : "text-sm"}
    >
      {children}
    </p>
  );
}

/** Shown instead of auth forms when the API runs in dev_local mode. */
function AccountsOff() {
  return (
    <FormCard title="Accounts are off" description="The API is running in dev_local mode.">
      <p className="text-sm text-muted-foreground">
        Every request is the local development user, so there is nothing to sign in to. Set{" "}
        <code>AUTH_MODE=accounts</code> in <code>.env</code> and restart the API to try accounts.
      </p>
    </FormCard>
  );
}

function useSubmit<T, R>(
  schema: Parameters<typeof parseForm<T>>[0],
  send: (data: T) => Promise<R>,
) {
  const [errors, setErrors] = useState<FieldErrors>({});
  const mutation = useMutation({ mutationFn: send });
  const onSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = parseForm(schema, new FormData(event.currentTarget));
    if (parsed.errors) {
      setErrors(parsed.errors);
      return;
    }
    setErrors({});
    mutation.mutate(parsed.data);
  };
  return { errors, mutation, onSubmit };
}

/** Second sign-in step: a code from the authenticator app, or a recovery code. */
function TwoFactorStep({
  mfaToken,
  onSignedIn,
  onRestart,
}: {
  mfaToken: string;
  onSignedIn: () => Promise<void>;
  onRestart: () => void;
}) {
  const [codeError, setCodeError] = useState<string | undefined>();
  const [useRecovery, setUseRecovery] = useState(false);
  const mutation = useMutation({
    mutationFn: async (code: string) => {
      await unwrap(
        api.POST("/api/v1/auth/login/mfa", {
          body: { mfa_token: mfaToken, code, client: "web" },
        }),
      );
      await onSignedIn();
    },
  });
  const expired = mutation.error instanceof ApiError && /expired/i.test(mutation.error.message);
  const onSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const code = formText(new FormData(event.currentTarget), "code").trim();
    const valid = useRecovery ? isRecoveryCode(code) : isTotpCode(code);
    if (!valid) {
      setCodeError(
        useRecovery
          ? "Enter one of your recovery codes."
          : "Enter the 6-digit code from your authenticator app.",
      );
      return;
    }
    setCodeError(undefined);
    mutation.mutate(useRecovery ? code : normalizeCode(code));
  };
  return (
    <FormCard
      title="Two-factor sign-in"
      description={
        useRecovery
          ? "Enter one of the recovery codes you saved. Each code works once."
          : "Enter the 6-digit code from your authenticator app."
      }
    >
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        <Field
          key={useRecovery ? "recovery" : "totp"}
          name="code"
          label={useRecovery ? "Recovery code" : "6-digit code"}
          inputMode={useRecovery ? "text" : "numeric"}
          autoComplete="one-time-code"
          autoFocus
          maxLength={useRecovery ? 24 : 9}
          error={codeError}
        />
        {mutation.isError ? <Notice tone="error">{errorMessage(mutation.error)}</Notice> : null}
        {expired ? (
          <Button type="button" variant="outline" onClick={onRestart}>
            Start again
          </Button>
        ) : (
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? "Checking…" : "Sign in"}
          </Button>
        )}
        <div className="flex justify-between text-sm">
          <button
            type="button"
            className="underline"
            onClick={() => {
              setUseRecovery(!useRecovery);
              setCodeError(undefined);
              mutation.reset();
            }}
          >
            {useRecovery ? "Use an app code" : "Use a recovery code"}
          </button>
          <button type="button" className="underline" onClick={onRestart}>
            Back
          </button>
        </div>
      </form>
    </FormCard>
  );
}

export function LoginForm() {
  const mode = useAuthMode();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const signedIn = async () => {
    await queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
    router.push("/");
  };
  const { errors, mutation, onSubmit } = useSubmit(loginSchema, async (data) => {
    const result = await unwrap(
      api.POST("/api/v1/auth/login", { body: { ...data, client: "web" } }),
    );
    if (result.mfa_required && result.mfa_token) {
      setMfaToken(result.mfa_token);
      return;
    }
    await signedIn();
  });
  if (mode === "dev_local") return <AccountsOff />;
  if (mfaToken) {
    return (
      <TwoFactorStep
        mfaToken={mfaToken}
        onSignedIn={signedIn}
        onRestart={() => {
          setMfaToken(null);
          mutation.reset();
        }}
      />
    );
  }
  return (
    <FormCard title="Sign in">
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        <Field name="email" label="Email" type="email" autoComplete="email" error={errors.email} />
        <Field
          name="password"
          label="Password"
          type="password"
          autoComplete="current-password"
          error={errors.password}
        />
        {mutation.isError ? <Notice tone="error">{errorMessage(mutation.error)}</Notice> : null}
        <Button type="submit" disabled={mutation.isPending}>
          {mutation.isPending ? "Signing in…" : "Sign in"}
        </Button>
        <div className="flex justify-between text-sm">
          <Link href="/forgot-password" className="underline">
            Forgot password?
          </Link>
          <Link href="/register" className="underline">
            Create an account
          </Link>
        </div>
      </form>
    </FormCard>
  );
}

export function RegisterForm() {
  const mode = useAuthMode();
  const { errors, mutation, onSubmit } = useSubmit(registerSchema, async (data) =>
    unwrap(
      api.POST("/api/v1/auth/register", {
        body: {
          display_name: data.display_name,
          email: data.email,
          password: data.password,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
        },
      }),
    ),
  );
  if (mode === "dev_local") return <AccountsOff />;
  if (mutation.isSuccess) {
    return (
      <FormCard title="Check your email">
        <Notice>{mutation.data.detail}</Notice>
      </FormCard>
    );
  }
  return (
    <FormCard
      title="Create an account"
      description="No bank logins and no card numbers: you add your cards and spending yourself."
    >
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        <Field
          name="display_name"
          label="Name"
          autoComplete="nickname"
          error={errors.display_name}
        />
        <Field name="email" label="Email" type="email" autoComplete="email" error={errors.email} />
        <Field
          name="password"
          label="Password"
          type="password"
          autoComplete="new-password"
          hint={`At least ${MIN_PASSWORD} characters. A short sentence works well.`}
          error={errors.password}
        />
        <Field
          name="confirm"
          label="Confirm password"
          type="password"
          autoComplete="new-password"
          error={errors.confirm}
        />
        {mutation.isError ? <Notice tone="error">{errorMessage(mutation.error)}</Notice> : null}
        <Button type="submit" disabled={mutation.isPending}>
          {mutation.isPending ? "Creating…" : "Create account"}
        </Button>
        <p className="text-sm">
          Already have an account?{" "}
          <Link href="/login" className="underline">
            Sign in
          </Link>
        </p>
      </form>
    </FormCard>
  );
}

export function ForgotPasswordForm() {
  const mode = useAuthMode();
  const { errors, mutation, onSubmit } = useSubmit(forgotSchema, async (data) =>
    unwrap(api.POST("/api/v1/auth/request-password-reset", { body: data })),
  );
  if (mode === "dev_local") return <AccountsOff />;
  return (
    <FormCard title="Reset your password" description="We'll email you a link to set a new one.">
      {mutation.isSuccess ? (
        <Notice>{mutation.data.detail}</Notice>
      ) : (
        <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
          <Field
            name="email"
            label="Email"
            type="email"
            autoComplete="email"
            error={errors.email}
          />
          {mutation.isError ? <Notice tone="error">{errorMessage(mutation.error)}</Notice> : null}
          <Button type="submit" disabled={mutation.isPending}>
            Send reset link
          </Button>
        </form>
      )}
    </FormCard>
  );
}

export function ResetPasswordForm() {
  const token = useSearchParams().get("token") ?? "";
  const { errors, mutation, onSubmit } = useSubmit(resetSchema, async (data) =>
    unwrap(api.POST("/api/v1/auth/reset-password", { body: { token, password: data.password } })),
  );
  if (!token) {
    return (
      <FormCard title="Reset your password">
        <Notice tone="error">This link is incomplete. Request a new one.</Notice>
      </FormCard>
    );
  }
  return (
    <FormCard title="Choose a new password">
      {mutation.isSuccess ? (
        <div className="flex flex-col gap-3">
          <Notice>{mutation.data.detail}</Notice>
          <Link href="/login" className="text-sm underline">
            Sign in
          </Link>
        </div>
      ) : (
        <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
          <Field
            name="password"
            label="New password"
            type="password"
            autoComplete="new-password"
            hint={`At least ${MIN_PASSWORD} characters. You'll be signed out everywhere.`}
            error={errors.password}
          />
          <Field
            name="confirm"
            label="Confirm new password"
            type="password"
            autoComplete="new-password"
            error={errors.confirm}
          />
          {mutation.isError ? <Notice tone="error">{errorMessage(mutation.error)}</Notice> : null}
          <Button type="submit" disabled={mutation.isPending}>
            Change password
          </Button>
        </form>
      )}
    </FormCard>
  );
}

export function VerifyEmail() {
  const token = useSearchParams().get("token") ?? "";
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async () => {
      const result = await unwrap(api.POST("/api/v1/auth/verify-email", { body: { token } }));
      await queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
      return result;
    },
  });
  const started = useRef(false);
  useEffect(() => {
    // Verify once on load; a token works only one time.
    if (token && !started.current) {
      started.current = true;
      mutation.mutate();
    }
  }, [token, mutation]);
  return (
    <FormCard title="Confirm your email">
      {!token ? (
        <Notice tone="error">This link is incomplete. Request a new one from your account.</Notice>
      ) : mutation.isSuccess ? (
        <Notice>{mutation.data.detail}</Notice>
      ) : mutation.isError ? (
        <Notice tone="error">{errorMessage(mutation.error)}</Notice>
      ) : (
        <Notice>Confirming…</Notice>
      )}
    </FormCard>
  );
}
