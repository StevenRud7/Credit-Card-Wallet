/**
 * CSV import, parsed in the browser (PROJECT_BRIEF.md 4.1, 10.3). Only normalized rows
 * leave the browser: date, signed amount in cents (or a kind), merchant text, and an
 * optional category, wallet card and note. The file itself is never uploaded.
 *
 * Card and account numbers never leave the browser either:
 * - columns whose header names a card number, account number, CVV, expiry or "last 4"
 *   are refused (never read);
 * - any other column holding card-number-like values is refused;
 * - card-number-like digit runs and masked numbers ("XXXX1234") are removed from the
 *   description and note before sending.
 */

export const MAX_FILE_BYTES = 1_000_000;
export const MAX_ROWS = 1000;

export type Field = "date" | "amount" | "description" | "category" | "card" | "kind" | "note";

export const FIELD_LABEL: Record<Field, string> = {
  date: "Date",
  amount: "Amount",
  description: "Merchant / description",
  category: "Category",
  card: "Card",
  kind: "Type (purchase or refund)",
  note: "Note",
};

/** column index per field (-1 = not in the file). */
export type Mapping = Record<Field, number>;

// A digit, then 11-18 more, each optionally after a space or dash (same as the API).
const CARD_NUMBER = /(?<!\d)\d(?:[ -]?\d){11,18}(?!\d)/g;
const MASKED = /(?<![A-Za-z0-9])(?:[*xX•#]{2,}[ -]?){1,4}\d{4}(?!\d)/g;
const SENSITIVE_HEADER =
  /card\s*(number|no\b|num|#)|account\s*(number|no\b|num|#)|\bacct\b|\bcvv|\bcvc|security\s*code|expir|\bexp\b|last\s*-?\s*(4|four)|ending\s*in/i;

/** Parse CSV text (RFC 4180: quoted fields, doubled quotes, CRLF or LF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  // Drop a leading byte-order mark (U+FEFF), which some exports start with.
  const input = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charAt(i);
    if (quoted) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && input[i + 1] === "\n") i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

export function looksLikeAccountNumber(text: string): boolean {
  CARD_NUMBER.lastIndex = 0;
  MASKED.lastIndex = 0;
  return CARD_NUMBER.test(text) || MASKED.test(text);
}

/** Remove card-number-like runs and masked numbers, then tidy the spacing. */
export function scrubNumbers(text: string): string {
  return text.replace(CARD_NUMBER, " ").replace(MASKED, " ").replace(/\s+/g, " ").trim();
}

export function isSensitiveHeader(header: string): boolean {
  return SENSITIVE_HEADER.test(header);
}

const GUESSES: [Field, RegExp][] = [
  ["date", /^(transaction\s*)?date$|^posted|^trans\.?\s*date|^date/i],
  ["amount", /amount|^debit$|^charge/i],
  ["description", /description|merchant|payee|^name$|details/i],
  ["category", /category/i],
  ["kind", /^type$|transaction\s*type|^kind$/i],
  ["card", /^card(\s*name)?$|^account$/i],
  ["note", /^note|memo/i],
];

/** Columns refused by their header (card or account numbers, CVV, expiry, last 4). */
export function sensitiveColumns(header: string[]): Set<number> {
  const refused = new Set<number>();
  header.forEach((h, i) => {
    if (isSensitiveHeader(h)) refused.add(i);
  });
  return refused;
}

/** Guess which column holds each field from the header row. */
export function guessMapping(header: string[], refused: Set<number>): Mapping {
  const mapping: Mapping = {
    date: -1,
    amount: -1,
    description: -1,
    category: -1,
    card: -1,
    kind: -1,
    note: -1,
  };
  const taken = new Set<number>();
  for (const [field, pattern] of GUESSES) {
    const index = header.findIndex(
      (h, i) => !refused.has(i) && !taken.has(i) && pattern.test(h.trim()),
    );
    if (index >= 0) {
      mapping[field] = index;
      taken.add(index);
    }
  }
  return mapping;
}

/** Columns (other than description and note) that hold card-number-like values. */
export function numberColumns(body: string[][], mapping: Mapping): Set<number> {
  const scrubbed = new Set([mapping.description, mapping.note]);
  const out = new Set<number>();
  for (const row of body) {
    row.forEach((cell, i) => {
      if (!scrubbed.has(i) && looksLikeAccountNumber(cell)) out.add(i);
    });
  }
  return out;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function iso(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1) return null;
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** "2026-11-05", "11/05/2026", "11/5/26", "05 Nov 2026", "Nov 5, 2026" -> "2026-11-05". */
export function parseDate(text: string): string | null {
  const t = text.trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(t);
  if (m) return iso(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(t);
  if (m) {
    const y = Number(m[3]);
    return iso(y < 100 ? 2000 + y : y, Number(m[1]), Number(m[2]));
  }
  m = /^(\d{1,2})\s+([a-z]{3})[a-z]*\.?\s+(\d{4})$/i.exec(t);
  if (m) {
    const month = MONTHS.indexOf((m[2] ?? "").toLowerCase()) + 1;
    return month ? iso(Number(m[3]), month, Number(m[1])) : null;
  }
  m = /^([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})$/i.exec(t);
  if (m) {
    const month = MONTHS.indexOf((m[1] ?? "").toLowerCase()) + 1;
    return month ? iso(Number(m[3]), month, Number(m[2])) : null;
  }
  return null;
}

/** "$1,234.56" -> 123456; "-12.50" and "(12.50)" -> -1250. Integer cents, never floats. */
export function parseAmount(text: string): number | null {
  let t = text.trim().replace(/[$\s,]/g, "");
  let sign = 1;
  if (/^\(.*\)$/.test(t)) {
    sign = -1;
    t = t.slice(1, -1);
  }
  if (t.startsWith("-")) {
    sign = -sign;
    t = t.slice(1);
  } else if (t.startsWith("+")) {
    t = t.slice(1);
  }
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(t);
  if (!m) return null;
  const cents = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? sign * cents : null;
}

export type Kind = "purchase" | "refund" | "skip";

/** A type column's value: refunds/credits, purchases/sales, or payments (skipped). */
export function parseKind(text: string): Kind | null {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  if (/payment|autopay|transfer|interest|fee adjustment/.test(t)) return "skip";
  if (/refund|return|credit|reversal/.test(t)) return "refund";
  if (/sale|purchase|debit|charge/.test(t)) return "purchase";
  return null;
}

export interface WalletCardLite {
  id: string;
  name: string;
  nickname: string | null;
}

/** Match a card column's text to a wallet card by nickname or name (case-insensitive). */
export function matchCard(text: string, cards: WalletCardLite[]): string | null {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  const exact = cards.find((c) => c.nickname?.toLowerCase() === t || c.name.toLowerCase() === t);
  if (exact) return exact.id;
  const partial = cards.filter(
    (c) => c.name.toLowerCase().includes(t) || (c.nickname ?? "").toLowerCase().includes(t),
  );
  return partial.length === 1 && partial[0] ? partial[0].id : null;
}

export interface DraftRow {
  line: number; // 1-based line in the file (after the header)
  occurred_on: string | null;
  amount_cents: number | null; // signed: negative = refund
  merchant_text: string;
  category: string | null;
  user_card_id: string | null;
  note: string | null;
  problems: string[];
  include: boolean;
}

export interface BuildOptions {
  mapping: Mapping;
  refused: Set<number>;
  /** Many issuers export purchases as negative amounts: flip every sign. */
  purchasesNegative: boolean;
  cards: WalletCardLite[];
  /** Used when a row's card can't be matched (or there's no card column). */
  defaultCardId: string | null;
}

function cell(row: string[], index: number, refused: Set<number>): string {
  if (index < 0 || refused.has(index)) return "";
  return (row[index] ?? "").trim();
}

/** Turn the file's data rows into draft rows (payments and blank lines are skipped). */
export function buildRows(body: string[][], options: BuildOptions): DraftRow[] {
  const { mapping, refused, purchasesNegative, cards, defaultCardId } = options;
  const out: DraftRow[] = [];
  body.forEach((row, i) => {
    const problems: string[] = [];
    const dateText = cell(row, mapping.date, refused);
    const occurred_on = parseDate(dateText);
    if (!occurred_on) problems.push(dateText ? `Unreadable date "${dateText}"` : "No date");
    let amount = parseAmount(cell(row, mapping.amount, refused));
    if (amount === null) problems.push("Unreadable amount");
    if (amount !== null && purchasesNegative) amount = -amount;
    const kind = parseKind(cell(row, mapping.kind, refused));
    if (kind === "skip") return; // card payments aren't spending
    if (amount !== null && kind !== null) {
      amount = kind === "refund" ? -Math.abs(amount) : Math.abs(amount);
    }
    const merchant = scrubNumbers(cell(row, mapping.description, refused)).slice(0, 200);
    if (!merchant) problems.push("No merchant or description");
    const cardText = cell(row, mapping.card, refused);
    const matched = cardText ? matchCard(cardText, cards) : null;
    if (cardText && !matched && !defaultCardId) problems.push(`No wallet card named "${cardText}"`);
    const note = scrubNumbers(cell(row, mapping.note, refused)).slice(0, 500);
    out.push({
      line: i + 1,
      occurred_on,
      amount_cents: amount,
      merchant_text: merchant,
      category: cell(row, mapping.category, refused) || null,
      user_card_id: matched ?? defaultCardId,
      note: note || null,
      problems,
      include: problems.length === 0 && amount !== 0,
    });
  });
  return out;
}
