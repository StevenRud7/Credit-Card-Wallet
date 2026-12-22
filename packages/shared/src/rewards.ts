export type RangePreset = "6m" | "12m" | "ytd" | "month";

function monthStart(year: number, monthIndex: number): string {
  const y = year + Math.floor(monthIndex / 12);
  const m = ((monthIndex % 12) + 12) % 12;
  return `${y}-${String(m + 1).padStart(2, "0")}-01`;
}

/**
 * Query range for a preset, given today as YYYY-MM-DD. "6m" sends nothing so the API uses
 * its default (this month and the five before it, in your time zone).
 */
export function rangeFor(preset: RangePreset, today: string): { from?: string; to?: string } {
  const [y, m] = today.split("-").map(Number);
  if (y === undefined || m === undefined) return {};
  switch (preset) {
    case "6m":
      return {};
    case "12m":
      return { from: monthStart(y, m - 1 - 11), to: today };
    case "ytd":
      return { from: `${y}-01-01`, to: today };
    case "month":
      return { from: monthStart(y, m - 1), to: today };
  }
}

/** Earned as a whole percent of optimal, or null when there was nothing to earn. */
export function capturePercent(earned: number, optimal: number): number | null {
  if (optimal <= 0) return null;
  return Math.round((Math.max(0, earned) / optimal) * 100);
}
