export interface ValuationRow {
  slug: string;
  override_cpp: string | null;
}

/** Why a typed cents-per-point value is invalid, or null if it's fine ("" = use default). */
export function cppError(text: string): string | null {
  const t = text.trim();
  if (t === "") return null;
  if (!/^\d+(\.\d{1,4})?$/.test(t)) return "Enter a number like 1.5";
  const value = Number(t);
  if (value < 0 || value > 10) return "Between 0 and 10 cents";
  return null;
}

/**
 * The overrides to send: only programs whose draft differs from what's saved.
 * An empty draft clears the override (null = use our default).
 */
export function changedOverrides(
  rows: ValuationRow[],
  drafts: Record<string, string>,
): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const row of rows) {
    const draft = drafts[row.slug];
    if (draft === undefined) continue;
    const next = draft.trim() === "" ? null : draft.trim();
    const saved = row.override_cpp;
    const same = next === null ? saved === null : saved !== null && Number(saved) === Number(next);
    if (!same) out[row.slug] = next;
  }
  return out;
}

/** Every IANA time zone this browser knows, with `current` included. */
export function timeZones(current: string): string[] {
  const zones = Intl.supportedValuesOf("timeZone");
  return zones.includes(current) ? zones : [current, ...zones];
}
