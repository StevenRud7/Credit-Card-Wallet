import { z } from "zod";

/** Mirrors the API limits (the API stays the source of truth). */
export const NOTE_MAX = 500;
export const MESSAGE_MAX = 2000;
export const SUGGESTED_MAX = 500;
export const URL_MAX = 500;
export const FIELD_MAX = 100;
export const MODERATOR_NOTE_MAX = 1000;

/** A plain http(s) link with a host and no embedded credentials, or empty. */
export function isWebLink(value: string): boolean {
  const text = value.trim();
  if (!text) return true;
  if (/\s/.test(text)) return false;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return false;
  }
  return (
    (url.protocol === "http:" || url.protocol === "https:") &&
    url.hostname !== "" &&
    url.username === "" &&
    url.password === ""
  );
}

/** 12-19 digits, optionally split by spaces or dashes: looks like a card/account number. */
export function looksLikeCardNumber(text: string): boolean {
  return /(?<!\d)\d(?:[ -]?\d){11,18}(?!\d)/.test(text);
}

const freeText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} can be at most ${max} characters.`)
    .refine((v) => !looksLikeCardNumber(v), {
      error: `${label} can't contain card or account numbers.`,
    });

export const dataReportSchema = z.object({
  field: freeText(FIELD_MAX, "This"),
  message: freeText(MESSAGE_MAX, "Your message").pipe(
    z.string().min(1, "Tell us what looks wrong."),
  ),
  suggested_value: freeText(SUGGESTED_MAX, "The suggested value"),
  source_url: z
    .string()
    .trim()
    .max(URL_MAX, `Use a link of at most ${URL_MAX} characters.`)
    .refine(isWebLink, { error: "Use a web address that starts with https://." }),
});

export const codingReportSchema = z.object({
  merchant_slug: z.string().min(1, "Choose a merchant from the list."),
  user_card_id: z.string().min(1, "Choose a card from your wallet."),
  observed_category: z.string().min(1, "Choose the category it earned as."),
  observed_multiplier: z
    .string()
    .trim()
    .refine((v) => v === "" || /^\d{1,3}(\.\d{1,2})?$/.test(v), {
      error: 'Use a number like "3" or "1.5".',
    }),
  occurred_on: z.string(),
  note: freeText(NOTE_MAX, "The note"),
});

/** "" -> null, for optional API fields. */
export function orNull(value: string): string | null {
  const text = value.trim();
  return text === "" ? null : text;
}

export type ReportStatus = "open" | "accepted" | "rejected";

/** Data reports are "resolved" or "dismissed"; merchant reports "accepted" or "rejected". */
export function statusLabel(kind: "merchant" | "data", status: ReportStatus): string {
  if (status === "open") return "Open";
  if (kind === "data") return status === "accepted" ? "Resolved" : "Dismissed";
  return status === "accepted" ? "Accepted" : "Rejected";
}

export interface ReviewState {
  stale: boolean;
  days_overdue: number;
  due_on: string | null;
  data_status: string;
}

/** Plain-language staleness for the card-data status table. */
export function reviewText(state: ReviewState, formatDate: (iso: string) => string): string {
  if (state.data_status !== "verified") return "Not verified";
  if (state.stale) {
    return state.days_overdue === 1 ? "1 day overdue" : `${state.days_overdue} days overdue`;
  }
  return state.due_on ? `Due ${formatDate(state.due_on)}` : "Due now";
}

/** "3 unread" style label for the notices indicator ("99+" past 99). */
export function unreadLabel(count: number): string {
  return count > 99 ? "99+" : String(count);
}
