"use client";

import { unwrap } from "@rp/api-client";
import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { useId, useState, type SyntheticEvent } from "react";

import { Field } from "@/components/auth-forms";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { errorMessage, parseForm, useMe, type FieldErrors } from "@/lib/auth";
import {
  dataReportSchema,
  FIELD_MAX,
  MESSAGE_MAX,
  orNull,
  SUGGESTED_MAX,
  URL_MAX,
} from "@rp/shared/reports";

/**
 * "Report outdated or incorrect data" for a card or merchant. Opens an inline form;
 * reports go to the moderation queue. Text is sent as plain text and never shown as HTML.
 */
export function ReportDataButton({
  entityType,
  slug,
  name,
}: {
  entityType: "card" | "merchant";
  slug: string;
  name: string;
}) {
  const me = useMe();
  const [open, setOpen] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const formId = useId();
  const send = useMutation({
    mutationFn: (body: {
      field: string;
      message: string;
      suggested_value: string;
      source_url: string;
    }) =>
      unwrap(
        api.POST("/api/v1/reports/data", {
          body: {
            entity_type: entityType,
            entity_slug: slug,
            field: orNull(body.field),
            message: body.message,
            suggested_value: orNull(body.suggested_value),
            source_url: orNull(body.source_url),
          },
        }),
      ),
  });

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = parseForm(dataReportSchema, new FormData(event.currentTarget));
    if (parsed.errors) {
      setErrors(parsed.errors);
      return;
    }
    setErrors({});
    send.mutate(parsed.data);
  };

  if (!open) {
    return (
      <Button
        variant="outline"
        size="sm"
        aria-expanded={false}
        aria-controls={formId}
        onClick={() => {
          setOpen(true);
          send.reset();
        }}
      >
        Report outdated or incorrect data
      </Button>
    );
  }

  return (
    <section
      id={formId}
      aria-label={`Report a problem with ${name}`}
      className="flex w-full max-w-xl flex-col gap-3 rounded-lg border p-3 text-sm"
    >
      <h2 className="font-semibold">Report outdated or incorrect data</h2>
      {me.data === null ? (
        <p>
          <Link href="/login" className="underline">
            Sign in
          </Link>{" "}
          to send a report.
        </p>
      ) : send.isSuccess ? (
        <p role="status">Thanks. We&apos;ll check it against the issuer&apos;s terms.</p>
      ) : (
        <form noValidate onSubmit={onSubmit} className="flex flex-col gap-3">
          <p className="text-muted-foreground">
            About <span className="font-medium text-foreground">{name}</span>. Please don&apos;t
            include card numbers or personal details.
          </p>
          <Field
            name="field"
            label="What looks wrong? (optional)"
            placeholder="e.g. annual fee, dining rate"
            maxLength={FIELD_MAX}
            error={errors.field}
          />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${formId}-message`}>Details</Label>
            <textarea
              id={`${formId}-message`}
              name="message"
              rows={4}
              maxLength={MESSAGE_MAX}
              required
              aria-invalid={errors.message ? true : undefined}
              aria-describedby={errors.message ? `${formId}-message-error` : undefined}
              className="rounded-lg border border-input bg-transparent px-2.5 py-1.5 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
            />
            {errors.message ? (
              <p id={`${formId}-message-error`} className="text-destructive">
                {errors.message}
              </p>
            ) : null}
          </div>
          <Field
            name="suggested_value"
            label="What it should be (optional)"
            maxLength={SUGGESTED_MAX}
            error={errors.suggested_value}
          />
          <Field
            name="source_url"
            label="Where you saw it (optional link)"
            type="url"
            inputMode="url"
            placeholder="https://"
            maxLength={URL_MAX}
            error={errors.source_url}
          />
          {send.isError ? (
            <p role="alert" className="text-destructive">
              {errorMessage(send.error)}
            </p>
          ) : null}
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={send.isPending}>
              {send.isPending ? "Sending…" : "Send report"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setOpen(false);
                setErrors({});
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}
      {send.isSuccess || me.data === null ? (
        <div>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setOpen(false);
            }}
          >
            Close
          </Button>
        </div>
      ) : null}
    </section>
  );
}
