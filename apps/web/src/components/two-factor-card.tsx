"use client";

import { unwrap } from "@rp/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { QRCodeSVG } from "qrcode.react";
import { useState, type SyntheticEvent } from "react";

import { Field } from "@/components/auth-forms";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { errorMessage, formText } from "@/lib/auth";
import {
  groupSecret,
  isAnyCode,
  isTotpCode,
  normalizeCode,
  recoveryCodesText,
} from "@rp/shared/mfa";

const MFA_KEY = ["auth", "mfa"] as const;

function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="text-sm text-destructive">
      {errorMessage(error)}
    </p>
  );
}

/** Recovery codes, shown once, with copy and download. */
function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const download = () => {
    const url = URL.createObjectURL(new Blob([recoveryCodesText(codes)], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "rewards-planner-recovery-codes.txt";
    link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="flex flex-col gap-3 text-sm">
      <p role="status" className="font-medium">
        Save these recovery codes now. You won&apos;t see them again.
      </p>
      <p className="text-muted-foreground">
        If you lose your phone, each code signs you in once instead of an app code.
      </p>
      <ul className="grid grid-cols-2 gap-1 rounded-lg border p-3 font-mono sm:grid-cols-2">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={download}>
          Download as a text file
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            void navigator.clipboard.writeText(codes.join("\n")).then(() => {
              setCopied(true);
            });
          }}
        >
          {copied ? "Copied" : "Copy"}
        </Button>
        <Button size="sm" onClick={onDone}>
          I&apos;ve saved them
        </Button>
      </div>
    </div>
  );
}

function Setup({ onDone }: { onDone: () => void }) {
  const queryClient = useQueryClient();
  const [codeError, setCodeError] = useState<string | undefined>();
  const start = useMutation({
    mutationFn: (password: string) =>
      unwrap(api.POST("/api/v1/auth/mfa/setup", { body: { password } })),
  });
  const confirm = useMutation({
    mutationFn: (code: string) => unwrap(api.POST("/api/v1/auth/mfa/confirm", { body: { code } })),
    onSuccess: async () => {
      start.reset(); // forget the secret
      await queryClient.invalidateQueries({ queryKey: MFA_KEY });
    },
  });

  if (confirm.isSuccess) {
    return <RecoveryCodes codes={confirm.data.recovery_codes} onDone={onDone} />;
  }
  if (!start.isSuccess) {
    return (
      <form
        className="flex flex-col gap-3"
        onSubmit={(e: SyntheticEvent<HTMLFormElement>) => {
          e.preventDefault();
          start.mutate(formText(new FormData(e.currentTarget), "password"));
        }}
      >
        <Field
          name="password"
          label="Confirm with your password"
          type="password"
          autoComplete="current-password"
        />
        <ErrorText error={start.error} />
        <div className="flex gap-2">
          <Button type="submit" size="sm" disabled={start.isPending}>
            Continue
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        </div>
      </form>
    );
  }
  const onConfirm = (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const code = normalizeCode(formText(new FormData(e.currentTarget), "code"));
    if (!isTotpCode(code)) {
      setCodeError("Enter the 6-digit code from your app.");
      return;
    }
    setCodeError(undefined);
    confirm.mutate(code);
  };
  return (
    <div className="flex flex-col gap-4 text-sm">
      <ol className="flex list-decimal flex-col gap-1 pl-5">
        <li>Open an authenticator app (for example your phone&apos;s password manager).</li>
        <li>Scan this QR code, or type the key below.</li>
        <li>Enter the 6-digit code the app shows.</li>
      </ol>
      <div className="w-fit rounded-lg bg-white p-3">
        <QRCodeSVG
          value={start.data.otpauth_uri}
          size={176}
          marginSize={1}
          title="QR code for your authenticator app"
        />
      </div>
      <div>
        <p className="text-muted-foreground">Key for typing in by hand</p>
        <p className="font-mono text-base break-all select-all">{groupSecret(start.data.secret)}</p>
      </div>
      <form noValidate onSubmit={onConfirm} className="flex flex-col gap-3 sm:max-w-xs">
        <Field
          name="code"
          label="6-digit code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={9}
          error={codeError}
        />
        <ErrorText error={confirm.error} />
        <div className="flex gap-2">
          <Button type="submit" size="sm" disabled={confirm.isPending}>
            Turn on
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        </div>
      </form>
    </div>
  );
}

/** Password + code form for turning 2FA off or replacing recovery codes. */
function PasswordAndCode({
  submitLabel,
  destructive,
  onSubmit,
  pending,
  error,
  onCancel,
}: {
  submitLabel: string;
  destructive?: boolean;
  onSubmit: (body: { password: string; code: string }) => void;
  pending: boolean;
  error: unknown;
  onCancel: () => void;
}) {
  const [codeError, setCodeError] = useState<string | undefined>();
  return (
    <form
      noValidate
      className="flex flex-col gap-3 rounded-lg border p-3 sm:max-w-sm"
      onSubmit={(e: SyntheticEvent<HTMLFormElement>) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const code = formText(form, "code").trim();
        if (!isAnyCode(code)) {
          setCodeError("Enter a 6-digit app code or a recovery code.");
          return;
        }
        setCodeError(undefined);
        onSubmit({ password: formText(form, "password"), code });
      }}
    >
      <Field name="password" label="Password" type="password" autoComplete="current-password" />
      <Field
        name="code"
        label="App code or recovery code"
        autoComplete="one-time-code"
        maxLength={32}
        error={codeError}
      />
      <ErrorText error={error} />
      <div className="flex gap-2">
        <Button
          type="submit"
          size="sm"
          variant={destructive ? "destructive" : "default"}
          disabled={pending}
        >
          {submitLabel}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function Enabled({ codesLeft }: { codesLeft: number }) {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<"idle" | "disable" | "codes">("idle");
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: MFA_KEY });
  };
  const disable = useMutation({
    mutationFn: (body: { password: string; code: string }) =>
      unwrap(api.POST("/api/v1/auth/mfa/disable", { body })),
    onSuccess: refresh,
  });
  const regenerate = useMutation({
    mutationFn: (body: { password: string; code: string }) =>
      unwrap(api.POST("/api/v1/auth/mfa/recovery-codes", { body })),
    onSuccess: refresh,
  });

  if (regenerate.isSuccess) {
    return (
      <RecoveryCodes
        codes={regenerate.data.recovery_codes}
        onDone={() => {
          regenerate.reset();
          setMode("idle");
        }}
      />
    );
  }
  return (
    <div className="flex flex-col gap-3 text-sm">
      <p>
        Signing in asks for a code from your authenticator app.{" "}
        {codesLeft === 1 ? "1 recovery code left." : `${codesLeft} recovery codes left.`}
      </p>
      {mode === "disable" ? (
        <PasswordAndCode
          submitLabel="Turn off two-factor sign-in"
          destructive
          pending={disable.isPending}
          error={disable.error}
          onSubmit={(body) => {
            disable.mutate(body);
          }}
          onCancel={() => {
            setMode("idle");
            disable.reset();
          }}
        />
      ) : mode === "codes" ? (
        <PasswordAndCode
          submitLabel="Make new recovery codes"
          pending={regenerate.isPending}
          error={regenerate.error}
          onSubmit={(body) => {
            regenerate.mutate(body);
          }}
          onCancel={() => {
            setMode("idle");
            regenerate.reset();
          }}
        />
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setMode("codes");
            }}
          >
            New recovery codes…
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setMode("disable");
            }}
          >
            Turn off…
          </Button>
        </div>
      )}
    </div>
  );
}

/** Account > Two-factor sign-in (accounts mode only). */
export function TwoFactorCard() {
  const [settingUp, setSettingUp] = useState(false);
  const status = useQuery({
    queryKey: MFA_KEY,
    queryFn: () => unwrap(api.GET("/api/v1/auth/mfa")),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Two-factor sign-in
          {status.data?.enabled ? <Badge variant="secondary">On</Badge> : null}
        </CardTitle>
        <CardDescription>
          Ask for a code from an authenticator app after your password.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {status.isPending ? (
          <Skeleton className="h-10 w-full" />
        ) : status.isError ? (
          <ErrorText error={status.error} />
        ) : status.data.enabled ? (
          <Enabled codesLeft={status.data.recovery_codes_left} />
        ) : settingUp ? (
          <Setup
            onDone={() => {
              setSettingUp(false);
            }}
          />
        ) : (
          <Button
            variant="outline"
            onClick={() => {
              setSettingUp(true);
            }}
          >
            Set up two-factor sign-in
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
